package tn.esprit.microservice.profilms.service;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Optional;

import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.config.RabbitMQConfig;
import tn.esprit.microservice.profilms.dto.UpdateMeProfileRequestDTO;
import tn.esprit.microservice.profilms.entity.Utilisateur;
import tn.esprit.microservice.profilms.repository.UtilisateurRepository;

/**
 * Service métier pour la gestion des utilisateurs.
 * Gère le CRUD, la mise à jour du type de peau avec notification RabbitMQ,
 * et la liaison non destructive d'une identité Keycloak (« sub »).
 */
@Service
@RequiredArgsConstructor
@Transactional
public class UtilisateurService {

    private final UtilisateurRepository repository;
    private final RabbitTemplate rabbitTemplate;

    @Transactional(readOnly = true)
    public List<Utilisateur> findAll() {
        return repository.findAll();
    }

    @Transactional(readOnly = true)
    public Utilisateur findById(Long id) {
        return repository.findById(id)
            .orElseThrow(() -> new NoSuchElementException("Utilisateur introuvable : id=" + id));
    }

    @Transactional(readOnly = true)
    public Optional<Utilisateur> findByKeycloakSubject(String subject) {
        return repository.findByKeycloakSubject(subject);
    }

    public Utilisateur save(Utilisateur u) {
        // L'unicité de l'email est une contrainte DB : sans contrôle applicatif,
        // MySQL renvoie une violation 1062 et Spring un 500 opaque. On renvoie
        // un 409 explicite, comme pour les conflits d'identité Keycloak.
        if (u != null && u.getEmail() != null && !u.getEmail().isBlank()) {
            repository.findByEmail(u.getEmail())
                    .filter(other -> !other.getId().equals(u.getId()))
                    .ifPresent(other -> {
                        throw new ResponseStatusException(HttpStatus.CONFLICT,
                                "Cet email est déjà utilisé par un autre utilisateur");
                    });
        }
        return repository.save(u);
    }

    public Utilisateur update(Long id, Utilisateur updated) {
        Utilisateur existing = findById(id);
        if (updated.getEmail() != null && !updated.getEmail().isBlank()
                && !updated.getEmail().equals(existing.getEmail())) {
            repository.findByEmail(updated.getEmail())
                    .filter(other -> !other.getId().equals(id))
                    .ifPresent(other -> {
                        throw new ResponseStatusException(HttpStatus.CONFLICT,
                                "Cet email est déjà utilisé par un autre utilisateur");
                    });
        }
        existing.setNom(updated.getNom());
        existing.setPrenom(updated.getPrenom());
        existing.setEmail(updated.getEmail());
        existing.setTypePeau(updated.getTypePeau());
        return repository.save(existing);
    }

    public void delete(Long id) {
        findById(id); // lève 404 si absent
        repository.deleteById(id);
    }

    /**
     * Met à jour le type de peau, puis publie sur profil_maj_queue.
     *
     * Pourquoi RabbitMQ ici ? routine-ms doit réajuster l'écran solaire
     * (SPF50 vs SPF30) en fonction du nouveau type Fitzpatrick, sans que
     * profil-ms attende la réponse (communication asynchrone découplée).
     */
    public Utilisateur updateTypePeau(Long id, String newTypePeau) {
        Utilisateur u = findById(id);
        u.setTypePeau(newTypePeau);
        repository.save(u);

        // Publication sur profil_maj_queue — payload : { userId, newSkinType }.
        // Le consommateur NestJS est lié à skinbeauty.exchange avec
        // routingKey = profil_maj_queue ; l'exchange par défaut ne routera
        // jamais ce message vers cette queue.
        Map<String, Object> payload = new HashMap<>();
        payload.put("userId", id);
        payload.put("newSkinType", newTypePeau);
        rabbitTemplate.convertAndSend(
                RabbitMQConfig.EXCHANGE_NAME,
                RabbitMQConfig.PROFIL_MAJ_QUEUE,
                payload);

        return u;
    }

    /**
     * Liaison Just-In-Time d'une identité Keycloak, SANS DESTRUCTION DE DONNÉES.
     *
     * Cas 1 : le « sub » est déjà lié → idempotent, on renvoie le profil existant.
     * Cas 2 : une ligne historique avec le même email existe → on POSE le
     *         keycloakSubject dessus. L'id, les analyses et l'historique sont
     *         conservés : c'est la migration non destructive demandée.
     * Cas 3 : aucun profil → création à partir des claims JWT (sub, email)
     *         et des données minimum fournies par l'utilisateur.
     *
     * Un email déjà lié à un AUTRE « sub » est un conflit (409) : on ne
     * réattribue jamais silencieusement une identité.
     */
    public Utilisateur linkOrCreate(String subject, String email,
                                    String jwtNom, String jwtPrenom,
                                    String requestedNom, String requestedPrenom,
                                    String requestedTypePeau) {
        // Cas 1 — déjà lié
        Optional<Utilisateur> bySubject = repository.findByKeycloakSubject(subject);
        if (bySubject.isPresent()) {
            return bySubject.get();
        }

        // Cas 2 — ligne historique retrouvée par email : on la lie, on ne la supprime pas
        Optional<Utilisateur> byEmail = repository.findByEmail(email);
        if (byEmail.isPresent()) {
            Utilisateur existing = byEmail.get();
            if (existing.getKeycloakSubject() != null
                    && !existing.getKeycloakSubject().equals(subject)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Cet email est déjà lié à une autre identité Keycloak");
            }
            existing.setKeycloakSubject(subject);
            return repository.save(existing); // typePeau et nom conservés tels quels
        }

        // Cas 3 — création
        Utilisateur created = new Utilisateur();
        created.setKeycloakSubject(subject);
        created.setEmail(email);
        created.setNom(defaultString(requestedNom, jwtNom, "Utilisateur"));
        created.setPrenom(defaultString(requestedPrenom, jwtPrenom, "DeepSkyn"));
        created.setTypePeau(requestedTypePeau);
        return repository.save(created);
    }

    /**
     * Liaison paresseuse non destructive lors du premier GET /api/v1/me/profile.
     * Si une ligne historique porte le même email Keycloak, on y dépose le
     * « sub » : ses analyses et son historique restent accessibles.
     * Renvoie vide si aucune ligne historique n'existe (⇒ onboarding requis).
     */
    public Optional<Utilisateur> linkExistingByEmail(String subject, String email) {
        if (email == null || email.isBlank()) {
            return Optional.empty();
        }
        Optional<Utilisateur> byEmail = repository.findByEmail(email);
        if (byEmail.isEmpty()) {
            return Optional.empty();
        }
        Utilisateur existing = byEmail.get();
        if (existing.getKeycloakSubject() != null
                && !existing.getKeycloakSubject().equals(subject)) {
            return Optional.empty(); // conflit : on ne réattribue pas une identité
        }
        existing.setKeycloakSubject(subject);
        return Optional.of(repository.save(existing));
    }

    /** Mise à jour du profil de l'utilisateur identifié par son « sub ». */
    public Utilisateur updateMe(String subject, UpdateMeProfileRequestDTO body) {
        Utilisateur u = repository.findByKeycloakSubject(subject)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Aucun profil lié à cette identité Keycloak"));
        if (body.getNom() != null) u.setNom(body.getNom());
        if (body.getPrenom() != null) u.setPrenom(body.getPrenom());
        if (body.getTypePeau() != null) u.setTypePeau(body.getTypePeau());
        return repository.save(u);
    }

    private String defaultString(String... candidates) {
        for (String value : candidates) {
            if (value != null && !value.isBlank()) {
                return value;
            }
        }
        return null;
    }
}

package tn.esprit.microservice.profilms.service;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.entity.Utilisateur;
import tn.esprit.microservice.profilms.repository.UtilisateurRepository;

/**
 * Unique point de résolution d'identité et de contrôle d'appartenance.
 *
 * Règles (mission partie 2.2 / 2.3) :
 *  - l'identité vient exclusivement du claim « sub » du JWT vérifié ;
 *  - aucun userId fourni par le client n'est accepté comme preuve d'identité ;
 *  - un utilisateur ne peut accéder qu'à SES données (IDOR bloqué) ;
 *  - le rôle admin n'ouvre PAS l'accès aux données privées d'autrui.
 *
 * Les exceptions {@link ResponseStatusException} sont volontairement utilisées
 * ici : elles donnent un statut HTTP correct et restent testables sans
 * démarrer le contexte Spring.
 */
@Service
@RequiredArgsConstructor
public class CurrentUserService {

    private final UtilisateurRepository repository;

    /** Extrait le « sub » d'un JWT vérifié, ou lève 401. */
    public String requireSubject(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Jeton invalide : claim 'sub' absent");
        }
        return jwt.getSubject();
    }

    /** Résout le profil lié au « sub », ou lève 404 si le profil n'est pas lié. */
    public Utilisateur requireProfile(Jwt jwt) {
        String sub = requireSubject(jwt);
        return repository.findByKeycloakSubject(sub)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Aucun profil lié à cette identité Keycloak"));
    }

    /**
     * Vérifie que la ressource demandée appartient au « sub » authentifié.
     * Utilisé par les endpoints historiques /utilisateurs/{id}, /analyses, /alertes.
     */
    public void assertOwnership(Jwt jwt, Long resourceOwnerId) {
        assertOwnership(jwt, resourceOwnerId, false);
    }

    /**
     * Variante utilisée par le CRUD administratif de l'annuaire : le rôle admin
     * peut agir sur un autre utilisateur (contrat "CRUD utilisateurs"), alors
     * que les données privées (analyses, alertes, routines) restent strictement
     * personnelles — y compris pour un admin.
     */
    public void assertOwnership(Jwt jwt, Long resourceOwnerId, boolean allowAdmin) {
        if (allowAdmin && isAdmin(jwt)) {
            return;
        }
        Utilisateur profile = requireProfile(jwt);
        if (resourceOwnerId == null || !profile.getId().equals(resourceOwnerId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Accès refusé : cette ressource appartient à un autre utilisateur");
        }
    }

    /** Lit le rôle admin depuis le JWT (realm_access.roles). */
    @SuppressWarnings("unchecked")
    public boolean isAdmin(Jwt jwt) {
        if (jwt == null) {
            return false;
        }
        Map<String, Object> realmAccess = jwt.getClaim("realm_access");
        if (realmAccess == null || !(realmAccess.get("roles") instanceof List<?> roles)) {
            return false;
        }
        return roles.stream().anyMatch("admin"::equals);
    }
}

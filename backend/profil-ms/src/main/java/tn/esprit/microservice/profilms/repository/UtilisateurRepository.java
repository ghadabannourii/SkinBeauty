package tn.esprit.microservice.profilms.repository;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import tn.esprit.microservice.profilms.entity.Utilisateur;

@Repository
public interface UtilisateurRepository extends JpaRepository<Utilisateur, Long> {

    /** Résolution d'identité : le « sub » Keycloak est unique. */
    Optional<Utilisateur> findByKeycloakSubject(String keycloakSubject);

    boolean existsByKeycloakSubject(String keycloakSubject);

    Optional<Utilisateur> findByEmail(String email);
}

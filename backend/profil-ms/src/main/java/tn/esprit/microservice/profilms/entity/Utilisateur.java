package tn.esprit.microservice.profilms.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;

/**
 * Entité JPA — utilisateur DeepSkyn.
 *
 * typePeau = échelle Fitzpatrick I à VI.
 *
 * 🔐 Identité : {@code keycloakSubject} est le « sub » du token Keycloak.
 * C'est la SEULE clé d'identité fiable. Le nom, le prénom et l'email sont
 * des données de profil modifiables et ne doivent jamais servir à identifier
 * un utilisateur (l'ancien code faisait un matching par préfixe d'email,
 * ce qui permettait une usurpation d'identité).
 *
 * Migration non destructive : la colonne est nullable pour permettre aux
 * lignes existantes de continuer à charger ; le code applicatif exige sa
 * présence pour tout nouvel accès via /api/v1/me/**. Les anciennes lignes
 * seront liées explicitement (JIT) ou resteront inaccessibles — jamais
 * supprimées automatiquement.
 */
@Entity
@Table(name = "utilisateurs", indexes = {
    @Index(name = "idx_utilisateur_keycloak_subject", columnList = "keycloak_subject")
})
@Data
@NoArgsConstructor
@AllArgsConstructor
public class Utilisateur {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String nom;

    @Column(nullable = false)
    private String prenom;

    @Column(nullable = false, unique = true)
    private String email;

    /** Type Fitzpatrick : I, II, III, IV, V ou VI */
    @Column(nullable = false)
    private String typePeau;

    /** « sub » Keycloak — unique mais nullable pour la migration. */
    @Column(name = "keycloak_subject", unique = true, length = 255)
    private String keycloakSubject;

    /** Horodatage de la dernière modification du profil. */
    @Column(name = "last_updated_at")
    private LocalDateTime lastUpdatedAt;

    /** Constructeur historique à 5 arguments, conservé pour le seeder. */
    public Utilisateur(Long id, String nom, String prenom, String email, String typePeau) {
        this.id = id;
        this.nom = nom;
        this.prenom = prenom;
        this.email = email;
        this.typePeau = typePeau;
    }

    @PrePersist
    @PreUpdate
    void touchLastUpdatedAt() {
        this.lastUpdatedAt = LocalDateTime.now();
    }
}

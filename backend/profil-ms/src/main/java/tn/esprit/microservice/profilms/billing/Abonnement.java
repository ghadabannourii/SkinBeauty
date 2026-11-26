package tn.esprit.microservice.profilms.billing;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Abonnement d'un utilisateur. Une seule ligne active par utilisateur. */
@Entity
@Table(name = "abonnements", uniqueConstraints = {
        @UniqueConstraint(name = "uk_abonnement_utilisateur", columnNames = "utilisateur_id")
})
@Data
@NoArgsConstructor
@AllArgsConstructor
public class Abonnement {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "utilisateur_id", nullable = false)
    private Long utilisateurId;

    @Column(nullable = false, length = 40)
    private String planCode;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutAbonnement statut;

    @Column(nullable = false)
    private LocalDateTime dateDebut;

    @Column(nullable = false)
    private LocalDateTime dateFin;

    /** Renouvellement annulé : l'accès reste ouvert jusqu'à dateFin. */
    private LocalDateTime annuleLe;

    @Column(nullable = false, length = 30)
    private String fournisseur = "SANDBOX";
}

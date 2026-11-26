package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;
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

/** Paiement sandbox. Le montant est toujours calculé par le backend. */
@Entity
@Table(name = "paiements", uniqueConstraints = {
        @UniqueConstraint(name = "uk_paiement_checkout", columnNames = "checkout_id")
})
@Data
@NoArgsConstructor
@AllArgsConstructor
public class Paiement {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "utilisateur_id", nullable = false)
    private Long utilisateurId;

    @Column(nullable = false, length = 64, unique = true)
    private String checkoutId;

    @Column(nullable = false, length = 40)
    private String planCode;

    @Column(nullable = false, precision = 10, scale = 2)
    private BigDecimal montant;

    @Column(nullable = false, length = 3)
    private String devise = "EUR";

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutPaiement statut;

    @Column(nullable = false, length = 30)
    private String fournisseur = "SANDBOX";

    @Column(length = 120)
    private String referenceFournisseur;

    @Column(nullable = false)
    private LocalDateTime dateCreation;

    private LocalDateTime datePaiement;
}

package tn.esprit.microservice.profilms.billing;

import java.time.LocalDateTime;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** État d'abonnement renvoyé au frontend. Le droit Premium est calculé serveur. */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class SubscriptionDto {
    private String planCode;
    private String statut;
    private boolean actif;
    private boolean premium;
    private LocalDateTime dateDebut;
    private LocalDateTime dateFin;
    private LocalDateTime annuleLe;
    private boolean renouvellementAnnule;
    private String fournisseur;
}

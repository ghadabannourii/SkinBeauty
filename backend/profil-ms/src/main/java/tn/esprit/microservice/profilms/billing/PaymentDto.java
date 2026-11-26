package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;
import java.time.LocalDateTime;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class PaymentDto {
    private Long id;
    private String checkoutId;
    private String planCode;
    private BigDecimal montant;
    private String devise;
    private String statut;
    private String fournisseur;
    private String referenceFournisseur;
    private LocalDateTime dateCreation;
    private LocalDateTime datePaiement;
}

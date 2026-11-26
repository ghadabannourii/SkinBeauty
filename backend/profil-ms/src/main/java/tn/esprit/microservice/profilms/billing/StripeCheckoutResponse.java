package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Réponse du checkout Stripe. Le montant et la devise viennent du catalogue
 * serveur ; seule l'URL de paiement est renvoyée par Stripe.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class StripeCheckoutResponse {
    private String checkoutId;
    private String planCode;
    private BigDecimal montant;
    private String devise;
    private boolean sandbox;
    private String checkoutUrl;
    private String instructions;
}

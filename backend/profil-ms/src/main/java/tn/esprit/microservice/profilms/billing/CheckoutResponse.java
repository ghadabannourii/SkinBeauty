package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CheckoutResponse {
    private String checkoutId;
    private String planCode;
    private BigDecimal montant;
    private String devise;
    private boolean sandbox;
    private String instructions;
}

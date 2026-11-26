package tn.esprit.microservice.profilms.billing;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Une demande de checkout contient UNIQUEMENT un code de plan.
 * Tout montant envoyé par le client est absent du contrat : il ne peut donc
 * pas être accepté par le backend.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class CheckoutRequest {

    @NotBlank
    @Size(max = 40)
    private String planCode;
}

package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Contrat du webhook sandbox. Le montant sert à vérifier la commande côté serveur. */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class PaymentWebhookEventDto {

    @NotBlank
    @Size(max = 120)
    private String eventId;

    @NotBlank
    @Size(max = 60)
    private String eventType;

    @NotBlank
    @Size(max = 64)
    private String checkoutId;

    @NotBlank
    @Size(max = 120)
    private String paymentId;

    @NotBlank
    @Size(max = 30)
    private String status;

    @NotNull
    @DecimalMin("0.00")
    private BigDecimal montant;

    @NotBlank
    @Size(max = 3)
    private String devise;
}

package tn.esprit.microservice.profilms.billing;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Événement de webhook déjà appliqué.
 *
 * La clé primaire est l'identifiant fourni par le provider : un rejeu ne peut
 * pas créer une seconde ligne, donc ne peut pas activer deux fois l'abonnement.
 */
@Entity
@Table(name = "payment_webhook_events")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class PaymentWebhookEvent {

    @Id
    @Column(length = 120)
    private String eventId;

    @Column(nullable = false, length = 60)
    private String eventType;

    @Column(nullable = false, length = 64)
    private String checkoutId;

    @Column(nullable = false)
    private LocalDateTime receivedAt;
}

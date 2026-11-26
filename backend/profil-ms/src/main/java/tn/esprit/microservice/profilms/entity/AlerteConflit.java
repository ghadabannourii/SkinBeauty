package tn.esprit.microservice.profilms.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Entité JPA — alerte de conflit d'ingrédients.
 * Créée par AlerteConflitListener quand routine-ms publie sur conflit_detecte_queue.
 *
 * eventId permet l'IDEMPOTENCE : si RabbitMQ redelivre un message (retry,
 * reconnexion), on ne crée pas une seconde alerte pour le même événement.
 */
@Entity
@Table(name = "alertes_conflits")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class AlerteConflit {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false) private Long utilisateurId;
    @Column(nullable = false) private String routineId;
    @Column(nullable = false) private String severite;

    /** Détails textuels des conflits (ex: "Retinol + AHA/BHA : high") */
    @ElementCollection
    @CollectionTable(name = "alerte_details", joinColumns = @JoinColumn(name = "alerte_id"))
    @Column(name = "detail")
    private List<String> detailsConflits;

    @Column(nullable = false) private LocalDateTime dateCreation;

    /** Identifiant unique de l'événement (enveloppe RabbitMQ). Nullable = message historique. */
    @Column(name = "event_id", unique = true, length = 64)
    private String eventId;

    /** Corrélation avec l'analyse/routine d'origine, pour le traçage des logs. */
    @Column(name = "correlation_id", length = 64)
    private String correlationId;

    /** Etat de lecture de l'alerte — false par défaut pour les anciennes lignes. */
    @Column(name = "lu", nullable = false)
    private boolean lu = false;
}

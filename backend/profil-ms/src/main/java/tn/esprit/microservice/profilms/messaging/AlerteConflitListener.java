package tn.esprit.microservice.profilms.messaging;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.ObjectMapper;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import tn.esprit.microservice.profilms.config.RabbitMQConfig;
import tn.esprit.microservice.profilms.entity.AlerteConflit;
import tn.esprit.microservice.profilms.repository.AlerteConflitRepository;

/**
 * Consumer RabbitMQ — écoute conflit_detecte_queue.
 *
 * Enveloppe reçue de routine-ms (version 1) :
 *   { eventId, eventType, version, occurredAt, correlationId,
 *     userId, routineId, conflicts: [...], severity }
 *
 * Les champs d'enveloppe sont OPTIONNELS pour rester compatible avec les
 * messages historiques. eventId rend le traitement IDEMPOTENT : un redelivery
 * RabbitMQ ne crée pas une alerte en double.
 *
 * Les erreurs sont PROPAGÉES (au lieu d'être avalées) : Spring AMQP applique
 * alors la politique de retry puis route le message vers la DLQ.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class AlerteConflitListener {

    private final AlerteConflitRepository alerteRepository;
    private final ObjectMapper objectMapper;

    @RabbitListener(queues = RabbitMQConfig.CONFLIT_DETECTE_QUEUE)
    @SuppressWarnings("unchecked")
    public void handleConflitDetecte(Map<String, Object> payload) {
        String eventId = payload.get("eventId") == null
                ? null : payload.get("eventId").toString();
        String correlationId = payload.get("correlationId") == null
                ? null : payload.get("correlationId").toString();
        log.info("📥 Message reçu sur conflit_detecte_queue — eventId={}, correlationId={}",
                eventId, correlationId);

        // Idempotence : protège contre les redeliveries (retry, reconnexion).
        if (eventId != null && alerteRepository.existsByEventId(eventId)) {
            log.info("↩️ Événement {} déjà traité — ignored (idempotence)", eventId);
            return;
        }

        Long userId = Long.valueOf(String.valueOf(payload.get("userId")));
        String routineId = String.valueOf(payload.get("routineId"));
        String severity = String.valueOf(payload.get("severity"));

        List<String> details = new ArrayList<>();
        Object rawConflicts = payload.get("conflicts");
        if (rawConflicts instanceof List<?> conflicts) {
            for (Object item : conflicts) {
                Map<String, Object> conflict = (Map<String, Object>) item;
                details.add(String.format("%s + %s → %s : %s",
                        conflict.get("ingredientA"), conflict.get("ingredientB"),
                        conflict.get("severity"), conflict.get("recommendation")));
            }
        }

        AlerteConflit alerte = new AlerteConflit();
        alerte.setUtilisateurId(userId);
        alerte.setRoutineId(routineId);
        alerte.setSeverite(severity);
        alerte.setDetailsConflits(details);
        alerte.setDateCreation(LocalDateTime.now());
        alerte.setEventId(eventId);
        alerte.setCorrelationId(correlationId);

        alerteRepository.save(alerte);
        log.info("✅ AlerteConflit sauvegardée — userId={}, eventId={}", userId, eventId);
    }
}

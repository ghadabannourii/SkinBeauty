package tn.esprit.microservice.profilms;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.Queue;

import com.fasterxml.jackson.databind.ObjectMapper;

import tn.esprit.microservice.profilms.config.RabbitMQConfig;
import tn.esprit.microservice.profilms.entity.AlerteConflit;
import tn.esprit.microservice.profilms.messaging.AlerteConflitListener;
import tn.esprit.microservice.profilms.repository.AlerteConflitRepository;

/** Tests de fiabilité RabbitMQ (enveloppe, DLQ, idempotence). */
class RabbitMQReliabilityTests {

    private final RabbitMQConfig config = new RabbitMQConfig();

    @Test
    @DisplayName("La queue principale déclare son DLX : un message rejeté n'est pas perdu")
    void queueDeclaredAvecDlx() {
        Queue queue = config.conflitDetecteQueue();

        assertEquals(RabbitMQConfig.DLX_NAME,
                queue.getArguments().get("x-dead-letter-exchange"));
        assertEquals(RabbitMQConfig.CONFLIT_DETECTE_DLQ,
                queue.getArguments().get("x-dead-letter-routing-key"));
    }

    @Test
    @DisplayName("La DLQ est durable et liée à l'exchange des lettres mortes")
    void dlqDurableEtLiee() {
        Queue dlq = config.conflitDetecteDlq();
        Binding binding = config.conflitDetecteDlqBinding(
                dlq, config.deadLetterExchange());

        assertTrue(dlq.isDurable());
        assertEquals(RabbitMQConfig.CONFLIT_DETECTE_DLQ, binding.getDestination());
        assertEquals(RabbitMQConfig.DLX_NAME, binding.getExchange());
    }

    private Map<String, Object> payload(String eventId) {
        return Map.of(
                "eventId", eventId,
                "correlationId", "routine-42",
                "userId", 7,
                "routineId", "routine-42",
                "severity", "high",
                "conflicts", List.of(Map.of(
                        "ingredientA", "Retinol",
                        "ingredientB", "AHA/BHA",
                        "severity", "high",
                        "recommendation", "Espacer les applications")));
    }

    @Test
    @DisplayName("Un événement déjà traité ne crée PAS une seconde alerte (idempotence)")
    void redeliveryEstIgnore() {
        AlerteConflitRepository repo = mock(AlerteConflitRepository.class);
        when(repo.existsByEventId("evt-1")).thenReturn(true);
        AlerteConflitListener listener = new AlerteConflitListener(repo, new ObjectMapper());

        listener.handleConflitDetecte(payload("evt-1"));

        verify(repo, never()).save(any(AlerteConflit.class));
    }

    @Test
    @DisplayName("Un nouvel événement est persisté avec son eventId et sa corrélation")
    void nouvelEvenementEstPersiste() {
        AlerteConflitRepository repo = mock(AlerteConflitRepository.class);
        when(repo.existsByEventId("evt-2")).thenReturn(false);
        AlerteConflitListener listener = new AlerteConflitListener(repo, new ObjectMapper());

        listener.handleConflitDetecte(payload("evt-2"));

        org.mockito.ArgumentCaptor<AlerteConflit> captor =
                org.mockito.ArgumentCaptor.forClass(AlerteConflit.class);
        verify(repo).save(captor.capture());
        AlerteConflit saved = captor.getValue();
        assertEquals(7L, saved.getUtilisateurId());
        assertEquals("evt-2", saved.getEventId());
        assertEquals("routine-42", saved.getCorrelationId());
        assertNotNull(saved.getDateCreation());
        assertEquals(1, saved.getDetailsConflits().size());
    }

    @Test
    @DisplayName("Une erreur de traitement est propagée pour déclencher retry puis DLQ")
    void erreurEstPropagee() {
        AlerteConflitRepository repo = mock(AlerteConflitRepository.class);
        when(repo.existsByEventId("evt-3")).thenReturn(false);
        when(repo.save(any(AlerteConflit.class))).thenThrow(new IllegalStateException("DB down"));
        AlerteConflitListener listener = new AlerteConflitListener(repo, new ObjectMapper());

        try {
            listener.handleConflitDetecte(payload("evt-3"));
            throw new AssertionError("L'exception doit être propagée vers Spring AMQP");
        } catch (IllegalStateException expected) {
            assertEquals("DB down", expected.getMessage());
        }
    }
}

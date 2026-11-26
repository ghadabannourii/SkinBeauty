package tn.esprit.microservice.profilms;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

import java.lang.reflect.Field;

import jakarta.persistence.FetchType;
import jakarta.persistence.ManyToOne;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.DirectExchange;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;

import tn.esprit.microservice.profilms.config.RabbitMQConfig;
import tn.esprit.microservice.profilms.entity.AnalyseCutanee;

/**
 * Tests unitaires de stabilisation (phase 1).
 *
 * Ces tests ne démarrent PAS le contexte Spring : l'ancien {@code contextLoads()}
 * échouait hors Docker car le host {@code mysql} n'est pas résoluble, sans
 * jamais vérifier le moindre comportement métier. Ils protègent deux correctifs
 * non commités : le binding RabbitMQ et le fetch EAGER de AnalyseCutanee.
 */
class ProfilMsApplicationTests {

    private final RabbitMQConfig config = new RabbitMQConfig();

    @Test
    @DisplayName("L'exchange direct porte le nom partagé avec routine-ms et est durable")
    void exchangePartageLeNomAttendu() {
        DirectExchange exchange = config.skinbeautyExchange();

        assertEquals(RabbitMQConfig.EXCHANGE_NAME, exchange.getName());
        assertEquals("skinbeauty.exchange", exchange.getName());
        assertTrue(exchange.isDurable());
    }

    @Test
    @DisplayName("La queue des conflits est durable pour survivre aux redémarrages")
    void queueConflitEstDurable() {
        Queue queue = config.conflitDetecteQueue();

        assertEquals(RabbitMQConfig.CONFLIT_DETECTE_QUEUE, queue.getName());
        assertEquals("conflit_detecte_queue", queue.getName());
        assertTrue(queue.isDurable());
    }

    @Test
    @DisplayName("Le binding manquant est rétabli : exchange -> conflit_detecte_queue")
    void bindingRouteLesConflitsVersLaQueue() {
        Binding binding = config.conflitDetecteBinding(
                config.conflitDetecteQueue(), config.skinbeautyExchange());

        assertEquals(RabbitMQConfig.EXCHANGE_NAME, binding.getExchange());
        assertEquals(RabbitMQConfig.CONFLIT_DETECTE_QUEUE, binding.getDestination());
        assertEquals(RabbitMQConfig.CONFLIT_DETECTE_QUEUE, binding.getRoutingKey());
        assertEquals(Binding.DestinationType.QUEUE, binding.getDestinationType());
    }

    @Test
    @DisplayName("Le RabbitTemplate utilise bien le convertisseur JSON")
    void rabbitTemplateUtiliseLeConvertisseurJson() {
        RabbitTemplate template = config.rabbitTemplate(mock(ConnectionFactory.class));

        assertInstanceOf(Jackson2JsonMessageConverter.class, template.getMessageConverter());
    }

    @Test
    @DisplayName("AnalyseCutanee charge son utilisateur en EAGER (anti LazyInitializationException)")
    void analyseCutaneeUtiliseFetchEager() throws NoSuchFieldException {
        Field field = AnalyseCutanee.class.getDeclaredField("utilisateur");
        ManyToOne annotation = field.getAnnotation(ManyToOne.class);

        assertTrue(annotation != null, "@ManyToOne doit être présent sur utilisateur");
        assertEquals(FetchType.EAGER, annotation.fetch());
    }
}

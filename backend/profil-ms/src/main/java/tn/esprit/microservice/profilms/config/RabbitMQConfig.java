package tn.esprit.microservice.profilms.config;

import java.util.Map;

import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.DirectExchange;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Configuration RabbitMQ pour profil-ms.
 *
 * Règle : celui qui consomme déclare la queue ET le binding.
 * profil-ms consomme conflit_detecte_queue publiée par routine-ms
 * via skinbeauty.exchange (exchange direct).
 *
 * Fiabilité (mission partie 8.2) :
 *  - queue durable ;
 *  - exchange direct explicite (plus d'exchange par défaut) ;
 *  - DLQ : après épuisement des retries, un message en échec est routé vers
 *    conflit_detecte_dlq au lieu d'être perdu silencieusement ;
 *  - convertisseur JSON partagé par le producteur et le consommateur.
 */
@Configuration
public class RabbitMQConfig {

    public static final String CONFLIT_DETECTE_QUEUE  = "conflit_detecte_queue";
    public static final String CONFLIT_DETECTE_DLQ    = "conflit_detecte_dlq";
    public static final String ANALYSE_TERMINEE_QUEUE = "analyse_terminee_queue";
    public static final String PROFIL_MAJ_QUEUE       = "profil_maj_queue";
    public static final String EXCHANGE_NAME          = "skinbeauty.exchange";
    public static final String DLX_NAME               = "skinbeauty.dlx";

    /** Exchange direct déclaré aussi dans routine-ms — doit avoir le même nom */
    @Bean
    public DirectExchange skinbeautyExchange() {
        return new DirectExchange(EXCHANGE_NAME, true, false);
    }

    /** Exchange des lettres mortes : reçoit les messages définitivement rejetés. */
    @Bean
    public DirectExchange deadLetterExchange() {
        return new DirectExchange(DLX_NAME, true, false);
    }

    /**
     * Queue durable consommée par profil-ms.
     * Les arguments DLX/DLQ indiquent à RabbitMQ où router un message rejeté
     * après épuisement des tentatives (voir application.properties).
     */
    @Bean
    public Queue conflitDetecteQueue() {
        return new Queue(CONFLIT_DETECTE_QUEUE, true, false, false,
                Map.of(
                        "x-dead-letter-exchange", DLX_NAME,
                        "x-dead-letter-routing-key", CONFLIT_DETECTE_DLQ));
    }

    /** File d'attente des messages en échec définitif — investigable via l'UI RabbitMQ. */
    @Bean
    public Queue conflitDetecteDlq() {
        return new Queue(CONFLIT_DETECTE_DLQ, true);
    }

    @Bean
    public Binding conflitDetecteDlqBinding(Queue conflitDetecteDlq,
                                            DirectExchange deadLetterExchange) {
        return BindingBuilder
                .bind(conflitDetecteDlq)
                .to(deadLetterExchange)
                .with(CONFLIT_DETECTE_DLQ);
    }

    /**
     * Binding : skinbeauty.exchange → conflit_detecte_queue
     * avec routing key = "conflit_detecte_queue"
     * Sans ce binding, les messages publiés par routine-ms sur
     * skinbeauty.exchange ne sont jamais livrés à profil-ms.
     */
    @Bean
    public Binding conflitDetecteBinding(Queue conflitDetecteQueue,
                                          DirectExchange skinbeautyExchange) {
        return BindingBuilder
                .bind(conflitDetecteQueue)
                .to(skinbeautyExchange)
                .with(CONFLIT_DETECTE_QUEUE);
    }

    @Bean
    public Jackson2JsonMessageConverter messageConverter() {
        return new Jackson2JsonMessageConverter();
    }

    @Bean
    public RabbitTemplate rabbitTemplate(ConnectionFactory connectionFactory) {
        RabbitTemplate template = new RabbitTemplate(connectionFactory);
        template.setMessageConverter(messageConverter());
        return template;
    }
}

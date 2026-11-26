package tn.esprit.microservice.profilms.config;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Paramètres du circuit breaker appliqué aux appels Feign vers ROUTINE-MS.
 *
 * Les valeurs par défaut sont volontairement conservées ici pour que le
 * service démarre même si la configuration externe (Config Server) est
 * indisponible ; application.properties les explicite pour documentation.
 */
@ConfigurationProperties(prefix = RoutineMsResilienceProperties.PREFIX)
public record RoutineMsResilienceProperties(

        /** Pourcentage d'erreurs déclenchant l'ouverture du circuit. */
        @DefaultValue("50") float failureRateThreshold,

        /** Nombre minimal d'appels avant toute décision. */
        @DefaultValue("5") int minimumNumberOfCalls,

        /** Taille de la fenêtre glissante d'évaluation. */
        @DefaultValue("10") int slidingWindowSize,

        /** Appels autorisés en phase semi-ouverte. */
        @DefaultValue("3") int permittedNumberOfCallsInHalfOpenState,

        /** Durée d'ouverture (cooldown) avant nouvel essai. */
        @DefaultValue("30s") Duration waitDurationInOpenState) {

    public static final String PREFIX = "skinbeauty.routine-circuit-breaker";
}

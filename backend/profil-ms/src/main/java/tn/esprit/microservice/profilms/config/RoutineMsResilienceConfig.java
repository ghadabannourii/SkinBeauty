package tn.esprit.microservice.profilms.config;

import java.util.Map;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.cloud.openfeign.CircuitBreakerNameResolver;
import org.springframework.cloud.openfeign.FeignClientFactoryBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.server.ResponseStatusException;

import feign.FeignException;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;

/**
 * Circuit breaker des appels synchrones profil-ms -> routine-ms.
 *
 * Le client Feign est généré par {@code @FeignClient(name = "ROUTINE-MS")}
 * (interface laissée intacte). La résilience est donc branchée côté configuration :
 *  - les 3 méthodes partagent une seule instance de circuit breaker nommée
 *    {@code routineMs} (seuil, cooldown et fenêtre configurables) ;
 *  - le fallback explicite est injecté dans le FactoryBean Feign généré ;
 *  - un 404 métier n'est pas compté comme une panne du service distant.
 *
 * Les timeouts réseau, eux, sont portés par Feign (voir application.properties) :
 * le thread de requête est conservé pour ne pas perdre le JWT propagé par
 * {@link FeignAuthInterceptor}.
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(RoutineMsResilienceProperties.class)
public class RoutineMsResilienceConfig {

    public static final String FEIGN_CLIENT_NAME = "ROUTINE-MS";
    public static final String CIRCUIT_BREAKER_NAME = "routineMs";

    /** Une seule instance pour les 3 appels : la panne de routine-ms est globale. */
    @Bean
    CircuitBreakerNameResolver routineMsCircuitBreakerNameResolver() {
        return (clientName, target, method) -> CIRCUIT_BREAKER_NAME;
    }

    /** Remplace le registre Resilience4j par défaut pour cette application. */
    @Bean
    CircuitBreakerRegistry routineMsCircuitBreakerRegistry(RoutineMsResilienceProperties properties) {
        CircuitBreakerConfig config = CircuitBreakerConfig.custom()
                .failureRateThreshold(properties.failureRateThreshold())
                .minimumNumberOfCalls(properties.minimumNumberOfCalls())
                .slidingWindowSize(properties.slidingWindowSize())
                .permittedNumberOfCallsInHalfOpenState(
                        properties.permittedNumberOfCallsInHalfOpenState())
                .waitDurationInOpenState(properties.waitDurationInOpenState())
                .automaticTransitionFromOpenToHalfOpenEnabled(true)
                // Une absence de routine ou un refus d'accès n'est pas une panne.
                .ignoreExceptions(FeignException.NotFound.class, ResponseStatusException.class)
                .build();
        // La clé "default" est impérative : c'est elle que Resilience4j utilise
        // pour circuitBreaker(id). La clé nominale sert au factory Spring Cloud.
        return CircuitBreakerRegistry.of(Map.of(
                "default", config, CIRCUIT_BREAKER_NAME, config));
    }

    /** Fallback sans donnée fabriquée : voir {@link RoutineMsFallbackFactory}. */
    @Bean
    RoutineMsFallbackFactory routineMsFallbackFactory() {
        return new RoutineMsFallbackFactory();
    }

    /**
     * L'annotation {@code @FeignClient} ne peut pas être modifiée ici ; on lie
     * donc le fallback au FactoryBean généré avant son initialisation. Cela
     * équivaut à {@code fallbackFactory = RoutineMsFallbackFactory.class}
     * sans toucher à l'interface RoutineClient ni aux contrôleurs.
     */
    @Bean
    static BeanPostProcessor routineMsFallbackFactoryBinder() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessBeforeInitialization(Object bean, String beanName) {
                if (bean instanceof FeignClientFactoryBean factoryBean
                        && FEIGN_CLIENT_NAME.equals(factoryBean.getName())
                        && factoryBean.getFallbackFactory() == void.class) {
                    factoryBean.setFallbackFactory(RoutineMsFallbackFactory.class);
                }
                return bean;
            }
        };
    }
}

package tn.esprit.microservice.profilms.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.cloud.openfeign.CircuitBreakerNameResolver;
import org.springframework.cloud.openfeign.FeignClientFactoryBean;

import feign.FeignException;
import feign.Request;
import feign.Target;
import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import tn.esprit.microservice.profilms.feign.RoutineClient;

/** Tests unitaires de la configuration circuit breaker (aucun contexte applicatif complet). */
class RoutineMsResilienceConfigTests {

    private final RoutineMsResilienceConfig config = new RoutineMsResilienceConfig();

    @Test
    @DisplayName("Les propriétés sont liées et pilotent seuil, fenêtre et cooldown")
    void proprietesLieesAuRegistre() {
        new ApplicationContextRunner()
                .withUserConfiguration(RoutineMsResilienceConfig.class)
                .withPropertyValues(
                        "skinbeauty.routine-circuit-breaker.failure-rate-threshold=60",
                        "skinbeauty.routine-circuit-breaker.minimum-number-of-calls=4",
                        "skinbeauty.routine-circuit-breaker.sliding-window-size=8",
                        "skinbeauty.routine-circuit-breaker.permitted-number-of-calls-in-half-open-state=2",
                        "skinbeauty.routine-circuit-breaker.wait-duration-in-open-state=15s")
                .run(context -> {
                    RoutineMsResilienceProperties properties =
                            context.getBean(RoutineMsResilienceProperties.class);
                    assertEquals(60f, properties.failureRateThreshold());
                    assertEquals(4, properties.minimumNumberOfCalls());
                    assertEquals(Duration.ofSeconds(15), properties.waitDurationInOpenState());

                    CircuitBreakerConfig circuitBreakerConfig = context
                            .getBean(CircuitBreakerRegistry.class)
                            .circuitBreaker(RoutineMsResilienceConfig.CIRCUIT_BREAKER_NAME)
                            .getCircuitBreakerConfig();
                    assertEquals(60f, circuitBreakerConfig.getFailureRateThreshold());
                    assertEquals(4, circuitBreakerConfig.getMinimumNumberOfCalls());
                    assertEquals(8, circuitBreakerConfig.getSlidingWindowSize());
                    assertEquals(2, circuitBreakerConfig.getPermittedNumberOfCallsInHalfOpenState());
                    assertEquals(Duration.ofSeconds(15), Duration.ofMillis(
                            circuitBreakerConfig.getWaitIntervalFunctionInOpenState().apply(1)));
                });
    }

    @Test
    @DisplayName("Les valeurs par défaut permettent de démarrer sans Config Server")
    void valeursParDefaut() {
        new ApplicationContextRunner()
                .withUserConfiguration(RoutineMsResilienceConfig.class)
                .run(context -> {
                    RoutineMsResilienceProperties properties =
                            context.getBean(RoutineMsResilienceProperties.class);
                    assertEquals(50f, properties.failureRateThreshold());
                    assertEquals(5, properties.minimumNumberOfCalls());
                    assertEquals(10, properties.slidingWindowSize());
                    assertEquals(Duration.ofSeconds(30), properties.waitDurationInOpenState());

                    CircuitBreakerNameResolver resolver =
                            context.getBean(CircuitBreakerNameResolver.class);
                    Method getRoutine = Arrays.stream(RoutineClient.class.getDeclaredMethods())
                            .filter(method -> method.getName().equals("getRoutine"))
                            .findFirst().orElseThrow();
                    Target<?> target = new Target.HardCodedTarget<>(
                            RoutineClient.class, "ROUTINE-MS", "http://routine-ms");
                    assertEquals(RoutineMsResilienceConfig.CIRCUIT_BREAKER_NAME,
                            resolver.resolveCircuitBreakerName("ROUTINE-MS", target, getRoutine));
                });
    }

    @Test
    @DisplayName("Le fallback est lié au seul FactoryBean Feign de ROUTINE-MS")
    void fallbackLieAuFactoryBeanFeign() throws Exception {
        BeanPostProcessor binder = RoutineMsResilienceConfig.routineMsFallbackFactoryBinder();

        FeignClientFactoryBean routineMs = new FeignClientFactoryBean();
        routineMs.setName(RoutineMsResilienceConfig.FEIGN_CLIENT_NAME);
        assertEquals(void.class, routineMs.getFallbackFactory());

        assertSame(routineMs, binder.postProcessBeforeInitialization(routineMs, "routineClient"));
        assertSame(RoutineMsFallbackFactory.class, routineMs.getFallbackFactory());

        FeignClientFactoryBean autreClient = new FeignClientFactoryBean();
        autreClient.setName("AUTRE-MS");
        binder.postProcessBeforeInitialization(autreClient, "autreClient");
        assertEquals(void.class, autreClient.getFallbackFactory());
    }

    @Test
    @DisplayName("Le seuil atteint ouvre le circuit et le fallback refuse de fabriquer des données")
    void seuilAtteintOuvreLeCircuit() {
        RoutineMsResilienceProperties properties =
                new RoutineMsResilienceProperties(50f, 2, 2, 1, Duration.ofSeconds(30));
        CircuitBreakerRegistry registry = config.routineMsCircuitBreakerRegistry(properties);
        CircuitBreaker circuitBreaker =
                registry.circuitBreaker(RoutineMsResilienceConfig.CIRCUIT_BREAKER_NAME);

        for (int i = 0; i < 2; i++) {
            assertThrows(IllegalStateException.class,
                    () -> circuitBreaker.decorateSupplier(() -> {
                        throw new IllegalStateException("routine-ms down");
                    }).get());
        }

        assertEquals(CircuitBreaker.State.OPEN, circuitBreaker.getState());
        RoutineClient fallback = new RoutineMsFallbackFactory().create(
                CallNotPermittedException.createCallNotPermittedException(circuitBreaker));
        assertThrows(RoutineMsUnavailableException.class, () -> fallback.getRoutine(1L));
    }

    @Test
    @DisplayName("Un 404 métier n'est pas comptabilisé comme une panne de routine-ms")
    void notFoundNeDeclenchPasLeCircuit() {
        RoutineMsResilienceProperties properties =
                new RoutineMsResilienceProperties(50f, 2, 2, 1, Duration.ofSeconds(30));
        CircuitBreaker circuitBreaker = config.routineMsCircuitBreakerRegistry(properties)
                .circuitBreaker(RoutineMsResilienceConfig.CIRCUIT_BREAKER_NAME);
        Request request = Request.create(Request.HttpMethod.GET,
                "http://routine-ms/routines/user/1", Map.of(), (byte[]) null,
                StandardCharsets.UTF_8);
        FeignException.NotFound notFound =
                new FeignException.NotFound("absent", request, null, Map.of());

        assertSame(notFound, assertThrows(FeignException.NotFound.class,
                () -> circuitBreaker.decorateSupplier(() -> {
                    throw notFound;
                }).get()));
        assertEquals(CircuitBreaker.State.CLOSED, circuitBreaker.getState());
        assertEquals(0, circuitBreaker.getMetrics().getNumberOfFailedCalls());
    }
}

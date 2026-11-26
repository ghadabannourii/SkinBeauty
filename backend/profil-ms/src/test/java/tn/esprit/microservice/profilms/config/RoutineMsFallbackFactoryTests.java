package tn.esprit.microservice.profilms.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import feign.FeignException;
import feign.Request;
import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import tn.esprit.microservice.profilms.dto.GenerateRoutineRequestDTO;
import tn.esprit.microservice.profilms.feign.RoutineClient;

/** Tests unitaires du fallback : aucune donnée de routine ne doit être inventée. */
class RoutineMsFallbackFactoryTests {

    private final RoutineMsFallbackFactory factory = new RoutineMsFallbackFactory();

    private static Request request() {
        return Request.create(Request.HttpMethod.GET, "http://routine-ms/routines/user/1",
                Map.of(), (byte[]) null, StandardCharsets.UTF_8);
    }

    @Test
    @DisplayName("Circuit ouvert : les 3 méthodes lèvent une erreur 503 explicite")
    void circuitOuvertNeFabriqueAucuneDonnee() {
        CircuitBreaker circuitBreaker = CircuitBreaker.of("routineMs", CircuitBreakerConfig.ofDefaults());
        CallNotPermittedException cause =
                CallNotPermittedException.createCallNotPermittedException(circuitBreaker);

        RoutineClient fallback = factory.create(cause);

        RoutineMsUnavailableException getRoutine = assertThrows(RoutineMsUnavailableException.class,
                () -> fallback.getRoutine(1L));
        RoutineMsUnavailableException getConflicts = assertThrows(RoutineMsUnavailableException.class,
                () -> fallback.getConflicts(1L));
        RoutineMsUnavailableException generate = assertThrows(RoutineMsUnavailableException.class,
                () -> fallback.generateRoutine(new GenerateRoutineRequestDTO(1L, "III", 50, 30, 28)));

        assertEquals(RoutineMsUnavailableException.MESSAGE, getRoutine.getMessage());
        assertEquals(RoutineMsUnavailableException.MESSAGE, getConflicts.getMessage());
        assertEquals(RoutineMsUnavailableException.MESSAGE, generate.getMessage());
        assertSame(cause, getRoutine.getCause());
        assertSame(cause, generate.getCause());
    }

    @Test
    @DisplayName("Erreur réseau : même refus honnête de fabriquer une routine")
    void erreurReseauNeFabriqueAucuneDonnee() {
        IllegalStateException cause = new IllegalStateException("read timeout");

        RoutineClient fallback = factory.create(cause);

        assertThrows(RoutineMsUnavailableException.class, () -> fallback.getRoutine(7L));
        assertThrows(RoutineMsUnavailableException.class, () -> fallback.getConflicts(7L));
        assertThrows(RoutineMsUnavailableException.class,
                () -> fallback.generateRoutine(new GenerateRoutineRequestDTO(7L, "I", 10, 20, 25)));
    }

    @Test
    @DisplayName("404 métier préservé : le fallback ne le transforme pas en 503")
    void notFoundEstRethrowe() {
        FeignException.NotFound cause = new FeignException.NotFound(
                "aucune routine", request(), null, Map.of());

        assertSame(cause, assertThrows(FeignException.NotFound.class,
                () -> factory.create(cause).getRoutine(1L)));
    }

    @Test
    @DisplayName("401/403 préservés : un fallback ne masque pas un refus d'accès")
    void refusDaccesEstRethrowe() {
        FeignException.Unauthorized cause = new FeignException.Unauthorized(
                "token refusé", request(), null, Map.of());

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> factory.create(cause).getConflicts(1L));

        assertEquals(HttpStatus.UNAUTHORIZED, exception.getStatusCode());
        assertSame(cause, exception.getCause());
    }

    @Test
    @DisplayName("Service distant en erreur 503 : fallback 503, pas une liste vide")
    void erreurServeurNeFabriquePasUneListeVide() {
        FeignException.ServiceUnavailable cause = new FeignException.ServiceUnavailable(
                "down", request(), null, Map.of());

        RoutineMsUnavailableException exception = assertThrows(RoutineMsUnavailableException.class,
                () -> factory.create(cause).getConflicts(1L));

        assertEquals(RoutineMsUnavailableException.MESSAGE, exception.getMessage());
    }
}

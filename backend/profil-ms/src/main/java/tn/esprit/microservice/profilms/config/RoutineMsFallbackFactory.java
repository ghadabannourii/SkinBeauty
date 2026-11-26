package tn.esprit.microservice.profilms.config;

import org.springframework.cloud.openfeign.FallbackFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import feign.FeignException;
import tn.esprit.microservice.profilms.dto.ConflictDTO;
import tn.esprit.microservice.profilms.dto.GenerateRoutineRequestDTO;
import tn.esprit.microservice.profilms.dto.RoutineDTO;
import tn.esprit.microservice.profilms.feign.RoutineClient;

import java.util.List;

/**
 * Fallback des 3 appels Feign vers routine-ms.
 *
 * Règle simple : ne jamais inventer de données. En cas d'erreur technique ou de
 * circuit ouvert, les méthodes lèvent {@link RoutineMsUnavailableException}
 * (traduit en 503 par le contrôleur existant, sans modification de celui-ci).
 *
 * Les réponses métier explicites sont préservées : un 404 de routine-ms reste
 * un 404, un 401/403 reste un 401/403, afin qu'un fallback ne masque pas un
 * droit refusé ni une absence légitime de ressource.
 */
public class RoutineMsFallbackFactory implements FallbackFactory<RoutineClient> {

    @Override
    public RoutineClient create(Throwable cause) {
        if (cause instanceof FeignException.NotFound
                || cause instanceof ResponseStatusException) {
            throw (RuntimeException) cause;
        }
        if (cause instanceof FeignException feignException
                && (feignException.status() == 401 || feignException.status() == 403)) {
            throw new ResponseStatusException(
                    HttpStatus.valueOf(feignException.status()),
                    "routine-ms a refusé l'appel", cause);
        }
        return new RoutineClient() {
            @Override
            public RoutineDTO getRoutine(Long userId) {
                throw unavailable(cause);
            }

            @Override
            public List<ConflictDTO> getConflicts(Long userId) {
                throw unavailable(cause);
            }

            @Override
            public RoutineDTO generateRoutine(GenerateRoutineRequestDTO request) {
                throw unavailable(cause);
            }
        };
    }

    private static RuntimeException unavailable(Throwable cause) {
        return new RoutineMsUnavailableException(cause);
    }
}

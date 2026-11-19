package tn.esprit.microservice.profilms.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.dto.AlertePageResponseDTO;
import tn.esprit.microservice.profilms.entity.AlerteConflit;
import tn.esprit.microservice.profilms.service.AlerteService;
import tn.esprit.microservice.profilms.service.CurrentUserService;

/**
 * API v1 des alertes : lecture paginée/filtrée et suivi de lecture.
 *
 * L'identité est TOUJOURS résolue depuis le « sub » du JWT vérifié : aucun
 * userId n'est accepté dans la requête, ce qui supprime la classe d'IDOR.
 * Les alertes ne sont jamais supprimées par ces endpoints (non destructif).
 */
@RestController
@RequestMapping("/api/v1/alertes")
@Validated
@RequiredArgsConstructor
public class AlerteV1Controller {

    private final AlerteService alerteService;
    private final CurrentUserService currentUserService;

    /** Liste paginée : filtres optionnels `lu` et `severite` (high/medium/low). */
    @GetMapping
    public AlertePageResponseDTO list(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) Boolean lu,
            @RequestParam(required = false) String severite,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Long userId = currentUserService.requireProfile(jwt).getId();
        return alerteService.findPage(userId, lu, severite, page, size);
    }

    /** Marque une alerte précise comme lue — ownership vérifié (404 sinon). */
    @PatchMapping("/{id}/read")
    public AlerteConflit markAsRead(@AuthenticationPrincipal Jwt jwt,
                                    @PathVariable Long id) {
        Long userId = currentUserService.requireProfile(jwt).getId();
        return alerteService.markAsRead(userId, id);
    }

    /** Marque toutes les alertes de l'utilisateur comme lues. */
    @PatchMapping("/read-all")
    public ResponseEntity<Integer> markAllAsRead(@AuthenticationPrincipal Jwt jwt) {
        Long userId = currentUserService.requireProfile(jwt).getId();
        return ResponseEntity.ok(alerteService.markAllAsRead(userId));
    }
}

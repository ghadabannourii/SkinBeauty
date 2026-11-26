package tn.esprit.microservice.profilms.controller;

import java.util.List;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.entity.AlerteConflit;
import tn.esprit.microservice.profilms.service.AlerteService;
import tn.esprit.microservice.profilms.service.CurrentUserService;

/** Contrôleur REST — alertes de conflits (base /alertes), restreint au propriétaire. */
@RestController
@RequestMapping("/alertes")
@RequiredArgsConstructor
public class AlerteController {

    private final AlerteService alerteService;
    private final CurrentUserService currentUserService;

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_admin')")
    public List<AlerteConflit> getAll() {
        return alerteService.findAll();
    }

    @GetMapping("/utilisateur/{userId}")
    public List<AlerteConflit> getByUtilisateur(@PathVariable Long userId,
                                                 @AuthenticationPrincipal Jwt jwt) {
        currentUserService.assertOwnership(jwt, userId);
        return alerteService.findByUtilisateurId(userId);
    }
}

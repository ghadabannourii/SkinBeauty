package tn.esprit.microservice.profilms.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.dto.CreateMeProfileRequestDTO;
import tn.esprit.microservice.profilms.dto.UpdateMeProfileRequestDTO;
import tn.esprit.microservice.profilms.dto.UtilisateurResponseDTO;
import tn.esprit.microservice.profilms.entity.Utilisateur;
import tn.esprit.microservice.profilms.service.CurrentUserService;
import tn.esprit.microservice.profilms.service.UtilisateurService;

/**
 * API versionnée d'identité — CONTRAT PROPOSÉ (voir docs/architecture/API_CONTRACTS.md).
 *
 * Points clés :
 *  - aucun {@code userId} n'est accepté dans l'URL ou le corps ;
 *  - l'identité est TOUJOURS le claim « sub » du JWT vérifié ;
 *  - POST est idempotent (liaison JIT) : un rechargement de page ne crée pas
 *    un doublon de profil.
 */
@RestController
@RequestMapping("/api/v1/me")
@RequiredArgsConstructor
@Validated
@PreAuthorize("isAuthenticated()")
public class MeController {

    private final CurrentUserService currentUserService;
    private final UtilisateurService utilisateurService;

    /**
     * Profil de l'utilisateur authentifié.
     * Si une ligne historique porte le même email, elle est liée au « sub »
     * de façon non destructive avant d'être renvoyée. 404 si aucun profil
     * ne peut être résolu (le frontend bascule alors vers l'onboarding).
     */
    @GetMapping("/profile")
    public UtilisateurResponseDTO getProfile(@AuthenticationPrincipal Jwt jwt) {
        String subject = currentUserService.requireSubject(jwt);
        Utilisateur profile = utilisateurService.findByKeycloakSubject(subject)
                .or(() -> utilisateurService.linkExistingByEmail(
                        subject, jwt.getClaimAsString("email")))
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Aucun profil lié à cette identité Keycloak"));
        return UtilisateurResponseDTO.from(profile, currentUserService.isAdmin(jwt));
    }

    /**
     * Lie (ou crée) le profil à l'identité Keycloak courante.
     * Si une ligne historique avec le même email existe, elle est LIÉE,
     * jamais supprimée (migration non destructive).
     */
    @PostMapping("/profile")
    public ResponseEntity<UtilisateurResponseDTO> createOrLinkProfile(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateMeProfileRequestDTO body) {

        String subject = currentUserService.requireSubject(jwt);
        String email = jwt.getClaimAsString("email");
        if (email == null || email.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Le jeton Keycloak doit contenir le claim 'email'");
        }

        boolean dejaLie = utilisateurService.findByKeycloakSubject(subject).isPresent();
        Utilisateur profil = utilisateurService.linkOrCreate(
                subject,
                email,
                jwt.getClaimAsString("family_name"),
                jwt.getClaimAsString("given_name"),
                body.getNom(),
                body.getPrenom(),
                body.getTypePeau());

        return ResponseEntity
                .status(dejaLie ? HttpStatus.OK : HttpStatus.CREATED)
                .body(UtilisateurResponseDTO.from(profil, currentUserService.isAdmin(jwt)));
    }

    /** Mise à jour partielle du profil courant. */
    @PatchMapping("/profile")
    public UtilisateurResponseDTO updateProfile(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody UpdateMeProfileRequestDTO body) {
        String subject = currentUserService.requireSubject(jwt);
        return UtilisateurResponseDTO.from(
                utilisateurService.updateMe(subject, body), currentUserService.isAdmin(jwt));
    }
}

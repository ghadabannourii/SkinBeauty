package tn.esprit.microservice.profilms.controller;

import java.util.List;
import java.util.NoSuchElementException;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.entity.AnalyseCutanee;
import tn.esprit.microservice.profilms.service.AnalyseService;
import tn.esprit.microservice.profilms.service.CurrentUserService;

/**
 * Contrôleur REST — analyses cutanées (base /analyses).
 * Chaque accès est restreint au propriétaire de l'analyse (claims JWT).
 */
@RestController
@RequestMapping("/analyses")
@RequiredArgsConstructor
public class AnalyseController {

    private final AnalyseService analyseService;
    private final CurrentUserService currentUserService;

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_admin')")
    public List<AnalyseCutanee> getAll() {
        return analyseService.findAll();
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> getById(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        try {
            AnalyseCutanee analyse = analyseService.findById(id);
            currentUserService.assertOwnership(jwt, analyse.getUtilisateur().getId());
            return ResponseEntity.ok(analyse);
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        }
    }

    @GetMapping("/utilisateur/{userId}")
    public List<AnalyseCutanee> getByUtilisateur(@PathVariable Long userId,
                                                  @AuthenticationPrincipal Jwt jwt) {
        currentUserService.assertOwnership(jwt, userId);
        return analyseService.findByUtilisateurId(userId);
    }

    /** Supprime SA propre analyse — les admin ne contournent pas l'ownership. */
    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        try {
            AnalyseCutanee analyse = analyseService.findById(id);
            currentUserService.assertOwnership(jwt, analyse.getUtilisateur().getId());
            analyseService.delete(id);
            return ResponseEntity.noContent().build();
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        }
    }

    /**
     * Crée une analyse et publie automatiquement sur analyse_terminee_queue
     * pour déclencher la génération de routine dans routine-ms.
     */
    @PostMapping
    public ResponseEntity<?> create(@RequestBody AnalyseCutanee analyse,
                                     @AuthenticationPrincipal Jwt jwt) {
        try {
            if (analyse.getUtilisateur() == null || analyse.getUtilisateur().getId() == null) {
                return ResponseEntity.badRequest().body("utilisateur requis");
            }
            currentUserService.assertOwnership(jwt, analyse.getUtilisateur().getId());
            return ResponseEntity.status(201).body(analyseService.save(analyse));
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        }
    }
}

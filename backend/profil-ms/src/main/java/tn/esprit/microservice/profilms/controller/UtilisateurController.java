package tn.esprit.microservice.profilms.controller;

import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import feign.FeignException;
import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.dto.ConflictDTO;
import tn.esprit.microservice.profilms.dto.GenerateRoutineRequestDTO;
import tn.esprit.microservice.profilms.dto.RoutineDTO;
import tn.esprit.microservice.profilms.entity.AnalyseCutanee;
import tn.esprit.microservice.profilms.entity.Utilisateur;
import tn.esprit.microservice.profilms.feign.RoutineClient;
import tn.esprit.microservice.profilms.service.AnalyseService;
import tn.esprit.microservice.profilms.service.CurrentUserService;
import tn.esprit.microservice.profilms.service.UtilisateurService;

/**
 * Contrôleur REST historique — gestion des utilisateurs (base /utilisateurs).
 *
 * ⚠️ Ces routes restent pour compatibilité avec le frontend existant, mais
 * elles sont désormais protégées : identité via le JWT « sub » et vérification
 * d'appartenance sur chaque ressource. La nouvelle API est /api/v1/me/**.
 */
@RestController
@RequestMapping("/utilisateurs")
@RequiredArgsConstructor
public class UtilisateurController {

    private final UtilisateurService utilisateurService;
    private final AnalyseService analyseService;
    private final RoutineClient routineClient;
    private final CurrentUserService currentUserService;

    /** Listing global : strictement réservé à l'administration. */
    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_admin')")
    public List<Utilisateur> getAll() {
        return utilisateurService.findAll();
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> getById(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        try {
            currentUserService.assertOwnership(jwt, id, true);
            return ResponseEntity.ok(utilisateurService.findById(id));
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        }
    }

    /** Création administrative : la création utilisateur normale passe par POST /api/v1/me/profile. */
    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_admin')")
    public Utilisateur create(@RequestBody Utilisateur u) {
        return utilisateurService.save(u);
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> update(@PathVariable Long id,
                                     @RequestBody Utilisateur u,
                                     @AuthenticationPrincipal Jwt jwt) {
        try {
            currentUserService.assertOwnership(jwt, id, true);
            return ResponseEntity.ok(utilisateurService.update(id, u));
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        }
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        try {
            currentUserService.assertOwnership(jwt, id, true);
            utilisateurService.delete(id);
            return ResponseEntity.noContent().build();
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        }
    }

    /** Met à jour le typePeau et publie sur profil_maj_queue */
    @PutMapping("/{id}/type-peau")
    public ResponseEntity<?> updateTypePeau(@PathVariable Long id,
                                             @RequestBody Map<String, String> body,
                                             @AuthenticationPrincipal Jwt jwt) {
        try {
            currentUserService.assertOwnership(jwt, id, true);
            return ResponseEntity.ok(utilisateurService.updateTypePeau(id, body.get("typePeau")));
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        }
    }

    /** Appel Feign synchrone → GET /routines/user/{userId} */
    @GetMapping("/{id}/routine")
    public ResponseEntity<?> getRoutine(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        try {
            currentUserService.assertOwnership(jwt, id);
            RoutineDTO routine = routineClient.getRoutine(id);
            return ResponseEntity.ok(routine);
        } catch (FeignException.NotFound e) {
            return ResponseEntity.status(404).body("Aucune routine trouvée pour cet utilisateur");
        } catch (ResponseStatusException e) {
            throw e; // 401/403 : ne jamais transformer en 503
        } catch (Exception e) {
            return ResponseEntity.status(503).body("routine-ms indisponible : " + e.getMessage());
        }
    }

    /** Appel Feign synchrone → GET /routines/user/{userId}/conflicts */
    @GetMapping("/{id}/conflits")
    public ResponseEntity<?> getConflits(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        try {
            currentUserService.assertOwnership(jwt, id);
            List<ConflictDTO> conflicts = routineClient.getConflicts(id);
            return ResponseEntity.ok(conflicts);
        } catch (FeignException.NotFound e) {
            return ResponseEntity.status(404).body("Aucune routine trouvée pour cet utilisateur");
        } catch (ResponseStatusException e) {
            throw e; // 401/403 : ne jamais transformer en 503
        } catch (Exception e) {
            return ResponseEntity.status(503).body("routine-ms indisponible : " + e.getMessage());
        }
    }

    /** Appel Feign synchrone → POST /routines/generate. */
    @PostMapping("/{id}/routine/regenerer")
    public ResponseEntity<?> regenererRoutine(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        try {
            currentUserService.assertOwnership(jwt, id);
            Utilisateur user = utilisateurService.findById(id);
            List<AnalyseCutanee> analyses = analyseService.findByUtilisateurId(id);
            if (analyses.isEmpty()) {
                return ResponseEntity.badRequest().body("Aucune analyse disponible pour générer une routine");
            }
            AnalyseCutanee derniere = analyses.get(0); // triées par date DESC
            GenerateRoutineRequestDTO req = new GenerateRoutineRequestDTO(
                    id, user.getTypePeau(), derniere.getScore(),
                    derniere.getAgeReel(), derniere.getAgePeau()
            );
            return ResponseEntity.ok(routineClient.generateRoutine(req));
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        } catch (ResponseStatusException e) {
            throw e; // 401/403 : ne jamais transformer en 503
        } catch (Exception e) {
            return ResponseEntity.status(503).body("routine-ms indisponible : " + e.getMessage());
        }
    }
}

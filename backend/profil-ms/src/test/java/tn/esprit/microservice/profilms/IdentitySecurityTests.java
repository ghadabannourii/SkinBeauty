package tn.esprit.microservice.profilms;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import tn.esprit.microservice.profilms.controller.AnalyseController;
import tn.esprit.microservice.profilms.dto.CreateMeProfileRequestDTO;
import tn.esprit.microservice.profilms.entity.AnalyseCutanee;
import tn.esprit.microservice.profilms.entity.Utilisateur;
import tn.esprit.microservice.profilms.repository.AnalyseCutaneeRepository;
import tn.esprit.microservice.profilms.repository.UtilisateurRepository;
import tn.esprit.microservice.profilms.service.AnalyseService;
import tn.esprit.microservice.profilms.service.CurrentUserService;
import tn.esprit.microservice.profilms.service.UtilisateurService;

/**
 * Tests de la phase 2 — identité Keycloak et contrôles d'appartenance.
 *
 * Aucun contexte Spring n'est démarré : ces tests sont rapides, reproductibles
 * et ne nécessitent ni MySQL ni Keycloak.
 */
class IdentitySecurityTests {

    // ── Fabrique de JWT de test ──────────────────────────────────────────────

    private Jwt jwt(String sub, String... roles) {
        Jwt.Builder builder = Jwt.withTokenValue("token-de-test")
                .header("alg", "none")
                .claim("sub", sub)
                .claim("email", sub + "@deepskyn.tn")
                .claim("given_name", "Alice")
                .claim("family_name", "Dupont");
        if (roles.length > 0) {
            builder.claim("realm_access", Map.of("roles", List.of(roles)));
        }
        return builder.build();
    }

    private Utilisateur user(Long id, String sub) {
        Utilisateur u = new Utilisateur();
        u.setId(id);
        u.setNom("Dupont");
        u.setPrenom("Alice");
        u.setEmail(sub + "@deepskyn.tn");
        u.setTypePeau("III");
        u.setKeycloakSubject(sub);
        return u;
    }

    private HttpStatusCode statusOf(Runnable action) {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class, action::run);
        return ex.getStatusCode();
    }

    // ── Résolution de l'identité ─────────────────────────────────────────────

    @Test
    @DisplayName("Un appel sans JWT est rejeté en 401")
    void jwtAbsentEst401() {
        CurrentUserService service = new CurrentUserService(mock(UtilisateurRepository.class));

        assertEquals(HttpStatus.UNAUTHORIZED, statusOf(() -> service.requireSubject(null)));
    }

    @Test
    @DisplayName("Un JWT sans claim 'sub' est rejeté en 401")
    void jwtSansSubEst401() {
        CurrentUserService service = new CurrentUserService(mock(UtilisateurRepository.class));
        Jwt sansSub = Jwt.withTokenValue("t").header("alg", "none")
                .claim("email", "sans-sub@deepskyn.tn").build();

        assertEquals(HttpStatus.UNAUTHORIZED, statusOf(() -> service.requireSubject(sansSub)));
    }

    @Test
    @DisplayName("Un sub non lié à un profil reçoit 404 (pas de création implicite sur GET)")
    void profilNonLieEst404() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByKeycloakSubject("sub-inconnu")).thenReturn(Optional.empty());
        CurrentUserService service = new CurrentUserService(repo);

        assertEquals(HttpStatus.NOT_FOUND, statusOf(() -> service.requireProfile(jwt("sub-inconnu"))));
    }

    // ── IDOR / accès horizontal et vertical ──────────────────────────────────

    @Test
    @DisplayName("IDOR bloqué : un utilisateur ne peut pas lire les données d'un autre (403)")
    void idorBloque() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByKeycloakSubject("alice-sub")).thenReturn(Optional.of(user(1L, "alice-sub")));
        CurrentUserService service = new CurrentUserService(repo);

        assertEquals(HttpStatus.FORBIDDEN,
                statusOf(() -> service.assertOwnership(jwt("alice-sub"), 2L)));
    }

    @Test
    @DisplayName("Le propriétaire accède à sa propre ressource")
    void proprietaireAutorise() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByKeycloakSubject("alice-sub")).thenReturn(Optional.of(user(1L, "alice-sub")));
        CurrentUserService service = new CurrentUserService(repo);

        assertDoesNotThrow(() -> service.assertOwnership(jwt("alice-sub"), 1L));
    }

    @Test
    @DisplayName("Élévation verticale bloquée : un admin n'accède PAS aux données privées d'autrui")
    void adminNePassePasEnVertical() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByKeycloakSubject("admin-sub")).thenReturn(Optional.of(user(9L, "admin-sub")));
        CurrentUserService service = new CurrentUserService(repo);
        Jwt admin = jwt("admin-sub", "admin");

        assertTrue(service.isAdmin(admin));
        assertEquals(HttpStatus.FORBIDDEN,
                statusOf(() -> service.assertOwnership(admin, 1L)));
    }

    @Test
    @DisplayName("CRUD administratif : un admin peut agir sur un autre utilisateur")
    void adminPeutGererLAnnuaire() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByKeycloakSubject("user-sub")).thenReturn(Optional.of(user(2L, "user-sub")));
        CurrentUserService service = new CurrentUserService(repo);
        Jwt admin = jwt("admin-sub", "admin");

        assertDoesNotThrow(() -> service.assertOwnership(admin, 1L, true));
        assertEquals(HttpStatus.FORBIDDEN,
                statusOf(() -> service.assertOwnership(jwt("user-sub"), 1L, true)));
    }

    // ── Liaison JIT non destructive ──────────────────────────────────────────

    @Test
    @DisplayName("POST /me est idempotent : un sub déjà lié ne crée pas de doublon")
    void liaisonDejaExistanteEstIdempotente() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        Utilisateur existant = user(7L, "alice-sub");
        when(repo.findByKeycloakSubject("alice-sub")).thenReturn(Optional.of(existant));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));

        Utilisateur resultat = service.linkOrCreate(
                "alice-sub", "alice-sub@deepskyn.tn", "Dupont", "Alice", null, null, "III");

        assertEquals(7L, resultat.getId());
        verify(repo, never()).save(any());
    }

    @Test
    @DisplayName("Migration non destructive : une ligne historique est LIÉE par email, conservant id et typePeau")
    void migrationParEmailConserveLesDonnees() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        Utilisateur historique = user(42L, null);
        historique.setTypePeau("V");
        when(repo.findByKeycloakSubject("nouveau-sub")).thenReturn(Optional.empty());
        when(repo.findByEmail("alice-sub@deepskyn.tn")).thenReturn(Optional.of(historique));
        when(repo.save(any(Utilisateur.class))).thenAnswer(inv -> inv.getArgument(0));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));

        Utilisateur resultat = service.linkOrCreate(
                "nouveau-sub", "alice-sub@deepskyn.tn", "Autre", "Nom", "Autre", "Prenom", "I");

        assertEquals(42L, resultat.getId());
        assertEquals("V", resultat.getTypePeau(), "le type Fitzpatrick existant ne doit pas être écrasé");
        assertEquals("nouveau-sub", resultat.getKeycloakSubject());
        verify(repo).save(historique);
    }

    @Test
    @DisplayName("Un email déjà lié à un autre sub est un conflit (409), jamais une réattribution silencieuse")
    void emailDejaLieEst409() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByKeycloakSubject("sub-b")).thenReturn(Optional.empty());
        when(repo.findByEmail("alice@deepskyn.tn"))
                .thenReturn(Optional.of(user(1L, "sub-a")));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));

        assertEquals(HttpStatus.CONFLICT, statusOf(() -> service.linkOrCreate(
                "sub-b", "alice@deepskyn.tn", "Dupont", "Alice", null, null, "III")));
        verify(repo, never()).save(any());
    }

    @Test
    @DisplayName("Création JIT : le sub et l'email viennent du JWT, pas du corps")
    void creationJitUtiliseLesClaims() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByKeycloakSubject("sub-c")).thenReturn(Optional.empty());
        when(repo.findByEmail("sub-c@deepskyn.tn")).thenReturn(Optional.empty());
        when(repo.save(any(Utilisateur.class))).thenAnswer(inv -> inv.getArgument(0));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));

        Utilisateur cree = service.linkOrCreate(
                "sub-c", "sub-c@deepskyn.tn", "Dupont", "Alice", null, null, "II");

        assertEquals("sub-c", cree.getKeycloakSubject());
        assertEquals("sub-c@deepskyn.tn", cree.getEmail());
        assertEquals("Dupont", cree.getNom(), "le nom du JWT sert de repli");
        assertEquals("II", cree.getTypePeau());
    }

    @Test
    @DisplayName("GET /me lie paresseusement un profil historique par email sans écraser ses données")
    void liaisonParesseuseParEmail() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        Utilisateur historique = user(12L, null);
        historique.setTypePeau("V");
        when(repo.findByEmail("alice@skinbeauty.tn")).thenReturn(Optional.of(historique));
        when(repo.save(any(Utilisateur.class))).thenAnswer(inv -> inv.getArgument(0));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));

        Optional<Utilisateur> resultat = service.linkExistingByEmail("alice-sub", "alice@skinbeauty.tn");

        assertTrue(resultat.isPresent());
        assertEquals(12L, resultat.get().getId());
        assertEquals("V", resultat.get().getTypePeau());
        assertEquals("alice-sub", resultat.get().getKeycloakSubject());
    }

    @Test
    @DisplayName("La liaison paresseuse refuse un email déjà lié à un autre sub")
    void liaisonParesseuseRefuseConflit() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByEmail("alice@skinbeauty.tn")).thenReturn(Optional.of(user(1L, "autre-sub")));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));

        assertTrue(service.linkExistingByEmail("alice-sub", "alice@skinbeauty.tn").isEmpty());
        verify(repo, never()).save(any());
    }

    // ── Suppression d'une analyse : propriétaire uniquement ─────────────────

    private AnalyseController analyseController(UtilisateurRepository users, AnalyseService analyses) {
        return new AnalyseController(analyses, new CurrentUserService(users));
    }

    private AnalyseCutanee analyseDe(Long id, Long proprietaireId, String sub) {
        AnalyseCutanee analyse = new AnalyseCutanee();
        analyse.setId(id);
        analyse.setUtilisateur(user(proprietaireId, sub));
        return analyse;
    }

    @Test
    @DisplayName("DELETE /analyses/{id} : le propriétaire supprime son analyse (204)")
    void suppressionAnalyseParLeProprietaire() {
        UtilisateurRepository users = mock(UtilisateurRepository.class);
        AnalyseService analyses = mock(AnalyseService.class);
        when(users.findByKeycloakSubject("alice-sub")).thenReturn(Optional.of(user(5L, "alice-sub")));
        when(analyses.findById(12L)).thenReturn(analyseDe(12L, 5L, "alice-sub"));

        assertEquals(204, analyseController(users, analyses).delete(12L, jwt("alice-sub"))
                .getStatusCode().value());
        verify(analyses).delete(12L);
    }

    @Test
    @DisplayName("DELETE /analyses/{id} : un autre utilisateur reçoit 403 et rien n'est supprimé")
    void suppressionAnalyseIdorBloque() {
        UtilisateurRepository users = mock(UtilisateurRepository.class);
        AnalyseService analyses = mock(AnalyseService.class);
        when(users.findByKeycloakSubject("bob-sub")).thenReturn(Optional.of(user(6L, "bob-sub")));
        when(analyses.findById(12L)).thenReturn(analyseDe(12L, 5L, "alice-sub"));

        assertEquals(HttpStatus.FORBIDDEN,
                statusOf(() -> analyseController(users, analyses).delete(12L, jwt("bob-sub"))));
        verify(analyses, never()).delete(any());
    }

    @Test
    @DisplayName("AnalyseService.delete supprime l'entité trouvée")
    void serviceSupprimeAnalyse() {
        AnalyseCutaneeRepository repo = mock(AnalyseCutaneeRepository.class);
        AnalyseCutanee analyse = analyseDe(12L, 5L, "alice-sub");
        when(repo.findById(12L)).thenReturn(Optional.of(analyse));
        AnalyseService service = new AnalyseService(repo, mock(UtilisateurService.class),
                mock(RabbitTemplate.class));

        service.delete(12L);

        verify(repo).delete(analyse);
    }

    // ── Unicité de l'email sur le CRUD administratif ─────────────────────────

    @Test
    @DisplayName("Création admin : un email déjà utilisé renvoie 409, pas 500")
    void creationAdminEmailDupliqueEst409() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        when(repo.findByEmail("deja@deepskyn.tn")).thenReturn(Optional.of(user(1L, "sub-a")));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));
        Utilisateur doublon = new Utilisateur(null, "Dupont", "Alice", "deja@deepskyn.tn", "III");

        assertEquals(HttpStatus.CONFLICT, statusOf(() -> service.save(doublon)));
        verify(repo, never()).save(any());
    }

    @Test
    @DisplayName("Mise à jour admin : un email déjà utilisé renvoie 409 et ne modifie pas la ligne")
    void miseAJourAdminEmailDupliqueEst409() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        Utilisateur cible = user(2L, "sub-b");
        when(repo.findById(2L)).thenReturn(Optional.of(cible));
        when(repo.findByEmail("deja@deepskyn.tn")).thenReturn(Optional.of(user(1L, "sub-a")));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));
        Utilisateur update = new Utilisateur(2L, "Bernard", "Elodie", "deja@deepskyn.tn", "IV");

        assertEquals(HttpStatus.CONFLICT, statusOf(() -> service.update(2L, update)));
        assertEquals("sub-b@deepskyn.tn", cible.getEmail());
        verify(repo, never()).save(any());
    }

    @Test
    @DisplayName("Mise à jour admin : conserver son propre email reste autorisé")
    void miseAJourAdminMemoEmailAutorisée() {
        UtilisateurRepository repo = mock(UtilisateurRepository.class);
        Utilisateur cible = user(2L, "sub-b");
        when(repo.findById(2L)).thenReturn(Optional.of(cible));
        when(repo.findByEmail("sub-b@deepskyn.tn")).thenReturn(Optional.of(cible));
        when(repo.save(any(Utilisateur.class))).thenAnswer(inv -> inv.getArgument(0));
        UtilisateurService service = new UtilisateurService(repo, mock(RabbitTemplate.class));
        Utilisateur update = new Utilisateur(2L, "Bernard", "Elodie", "sub-b@deepskyn.tn", "IV");

        assertEquals("IV", service.update(2L, update).getTypePeau());
        verify(repo).save(cible);
    }

    // ── Validation des entrées ───────────────────────────────────────────────

    @Test
    @DisplayName("La validation rejette un type Fitzpatrick invalide (anti-donnée pourrie)")
    void validationFitzpatrick() {
        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();
        Set<?> valides = validator.validate(new CreateMeProfileRequestDTO("IV", "Dupont", "Alice"));
        Set<?> invalides = validator.validate(new CreateMeProfileRequestDTO("XVII", "Dupont", "Alice"));

        assertTrue(valides.isEmpty());
        assertEquals(1, invalides.size());
    }
}

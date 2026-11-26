package tn.esprit.microservice.profilms;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.web.server.ResponseStatusException;

import tn.esprit.microservice.profilms.dto.AlertePageResponseDTO;
import tn.esprit.microservice.profilms.entity.AlerteConflit;
import tn.esprit.microservice.profilms.repository.AlerteConflitRepository;
import tn.esprit.microservice.profilms.service.AlerteService;

/** Tests du suivi de lecture, des filtres et de la pagination des alertes. */
class AlertReadAndPaginationTests {

    private final AlerteConflitRepository repo = mock(AlerteConflitRepository.class);
    private final AlerteService service = new AlerteService(repo);

    private AlerteConflit alerte(long id, boolean lu) {
        AlerteConflit a = new AlerteConflit();
        a.setId(id);
        a.setLu(lu);
        return a;
    }

    @Test
    @DisplayName("La liste paginée est scoped à l'utilisateur et porte le compteur non lus")
    void pageFiltreeEtScopee() {
        when(repo.search(eq(7L), eq(false), eq("high"), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(alerte(1, false))));
        when(repo.countByUtilisateurIdAndLuFalse(7L)).thenReturn(3L);

        AlertePageResponseDTO page = service.findPage(7L, false, "high", 0, 20);

        assertEquals(1, page.getContent().size());
        assertEquals(3L, page.getUnreadCount());
        verify(repo).search(eq(7L), eq(false), eq("high"), any(Pageable.class));
    }

    @Test
    @DisplayName("Une taille de page abusive est refusée (400) — pas d'extract massif")
    void tailleDePageBornee() {
        assertThrows(ResponseStatusException.class, () -> service.findPage(7L, null, null, 0, 1000));
        verify(repo, never()).search(any(), any(), any(), any());
    }

    @Test
    @DisplayName("Marquer comme lu ne touche qu'une alerte appartenant à l'utilisateur")
    void marquerCommeLuAvecOwnership() {
        AlerteConflit own = alerte(5, false);
        when(repo.findByIdAndUtilisateurId(5L, 7L)).thenReturn(Optional.of(own));
        when(repo.save(own)).thenReturn(own);

        AlerteConflit updated = service.markAsRead(7L, 5L);

        assertTrue(updated.isLu());
        verify(repo).save(own);
    }

    @Test
    @DisplayName("Une alerte d'autrui n'est pas marquée comme lue (404 sans fuite)")
    void alerteDAutruiIntrouvable() {
        when(repo.findByIdAndUtilisateurId(5L, 7L)).thenReturn(Optional.empty());

        assertThrows(ResponseStatusException.class, () -> service.markAsRead(7L, 5L));
        verify(repo, never()).save(any());
    }

    @Test
    @DisplayName("Le marquage global passe par une requête dédiée, sans supprimer d'alerte")
    void marquerToutCommeLu() {
        when(repo.markAllAsReadByUtilisateurId(7L)).thenReturn(4);

        assertEquals(4, service.markAllAsRead(7L));
        verify(repo, never()).deleteAll();
    }
}

package tn.esprit.microservice.profilms.service;

import java.util.List;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.dto.AlertePageResponseDTO;
import tn.esprit.microservice.profilms.entity.AlerteConflit;
import tn.esprit.microservice.profilms.repository.AlerteConflitRepository;

/** Service métier pour la lecture des alertes de conflits reçues via RabbitMQ. */
@Service
@RequiredArgsConstructor
public class AlerteService {

    private static final int MAX_PAGE_SIZE = 100;

    private final AlerteConflitRepository repository;

    public List<AlerteConflit> findAll() {
        return repository.findAll();
    }

    public List<AlerteConflit> findByUtilisateurId(Long userId) {
        return repository.findByUtilisateurId(userId);
    }

    /**
     * Liste paginée et filtrée, strictement scoped à l'utilisateur authentifié.
     * La taille de page est bornée pour éviter un extract massif de données de santé.
     */
    @Transactional(readOnly = true)
    public AlertePageResponseDTO findPage(Long userId, Boolean lu, String severite,
                                          int page, int size) {
        if (page < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "page doit être >= 0");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "size doit être compris entre 1 et " + MAX_PAGE_SIZE);
        }
        String severityFilter = (severite == null || severite.isBlank()) ? null : severite;
        Pageable pageable = PageRequest.of(page, size);
        Page<AlerteConflit> result = repository.search(userId, lu, severityFilter, pageable);

        return AlertePageResponseDTO.builder()
                .content(result.getContent())
                .page(result.getNumber())
                .size(result.getSize())
                .totalElements(result.getTotalElements())
                .totalPages(result.getTotalPages())
                .unreadCount(repository.countByUtilisateurIdAndLuFalse(userId))
                .build();
    }

    /** Marque UNE alerte comme lue, après vérification d'appartenance. */
    @Transactional
    public AlerteConflit markAsRead(Long userId, Long alerteId) {
        AlerteConflit alerte = repository.findByIdAndUtilisateurId(alerteId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Alerte introuvable"));
        alerte.setLu(true);
        return repository.save(alerte);
    }

    /** Marque toutes les alertes de l'utilisateur comme lues (jamais supprimées). */
    @Transactional
    public int markAllAsRead(Long userId) {
        return repository.markAllAsReadByUtilisateurId(userId);
    }
}

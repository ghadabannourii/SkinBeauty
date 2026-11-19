package tn.esprit.microservice.profilms.dto;

import java.util.List;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import tn.esprit.microservice.profilms.entity.AlerteConflit;

/** Réponse paginée des alertes — contrat /api/v1/alertes. */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AlertePageResponseDTO {

    private List<AlerteConflit> content;
    private int page;
    private int size;
    private long totalElements;
    private int totalPages;
    /** Nombre d'alertes non lues de l'utilisateur (tous filtres confondus). */
    private long unreadCount;
}

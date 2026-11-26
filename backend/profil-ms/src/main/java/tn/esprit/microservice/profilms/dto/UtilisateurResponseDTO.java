package tn.esprit.microservice.profilms.dto;

import java.time.LocalDateTime;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import tn.esprit.microservice.profilms.entity.Utilisateur;

/**
 * DTO de sortie : on ne renvoie jamais l'entité JPA directement
 * (risque de fuite de champs et couplage persistance ↔ API).
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UtilisateurResponseDTO {

    private Long id;
    private String nom;
    private String prenom;
    private String email;
    private String typePeau;
    private String keycloakSubject;
    private LocalDateTime lastUpdatedAt;
    /** Rôle admin lu dans le JWT vérifié — jamais dans le corps de requête. */
    private boolean admin;

    public static UtilisateurResponseDTO from(Utilisateur u) {
        return UtilisateurResponseDTO.builder()
                .id(u.getId())
                .nom(u.getNom())
                .prenom(u.getPrenom())
                .email(u.getEmail())
                .typePeau(u.getTypePeau())
                .keycloakSubject(u.getKeycloakSubject())
                .lastUpdatedAt(u.getLastUpdatedAt())
                .build();
    }

    /** Variante avec rôle : utilisée par /api/v1/me/profile. */
    public static UtilisateurResponseDTO from(Utilisateur u, boolean admin) {
        UtilisateurResponseDTO dto = from(u);
        dto.setAdmin(admin);
        return dto;
    }
}

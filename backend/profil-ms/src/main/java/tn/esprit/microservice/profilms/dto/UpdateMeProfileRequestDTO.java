package tn.esprit.microservice.profilms.dto;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Corps de PATCH /api/v1/me/profile. Champs absents = non modifiés. */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class UpdateMeProfileRequestDTO {

    @Size(max = 100, message = "Le nom ne peut pas dépasser 100 caractères")
    private String nom;

    @Size(max = 100, message = "Le prénom ne peut pas dépasser 100 caractères")
    private String prenom;

    @Pattern(regexp = "^(I|II|III|IV|V|VI)$", message = "Type Fitzpatrick attendu : I, II, III, IV, V ou VI")
    private String typePeau;
}

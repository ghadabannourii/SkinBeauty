package tn.esprit.microservice.profilms.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Corps de POST /api/v1/me/profile.
 *
 * L'identité (sub, email) NE vient PAS du corps : elle est lue dans le JWT.
 * Seules les données de profil modifiables sont acceptées ici.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class CreateMeProfileRequestDTO {

    @NotBlank(message = "Le type de peau (Fitzpatrick) est obligatoire")
    @Pattern(regexp = "^(I|II|III|IV|V|VI)$", message = "Type Fitzpatrick attendu : I, II, III, IV, V ou VI")
    private String typePeau;

    @Size(max = 100, message = "Le nom ne peut pas dépasser 100 caractères")
    private String nom;

    @Size(max = 100, message = "Le prénom ne peut pas dépasser 100 caractères")
    private String prenom;
}

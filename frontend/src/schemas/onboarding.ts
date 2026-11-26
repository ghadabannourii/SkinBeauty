import { z } from "zod";

/** Échelle Fitzpatrick acceptée par profil-ms (champ `typePeau`). */
export const fitzpatrickTypes = ["I", "II", "III", "IV", "V", "VI"] as const;

/**
 * Les seules données réellement persistées par profil-ms à ce stade sont
 * nom, prénom et typePeau. Les allergènes/objectifs/consentements ne sont pas
 * simulés : ils nécessitent d'abord des colonnes backend dédiées.
 */
export const onboardingSchema = z.object({
  nom: z.string().trim().min(2, "Nom requis (2 caractères minimum)").max(80),
  prenom: z.string().trim().min(2, "Prénom requis (2 caractères minimum)").max(80),
  typePeau: z.enum(fitzpatrickTypes, { message: "Choisissez un phototype I à VI" }),
});

export type OnboardingValues = z.infer<typeof onboardingSchema>;

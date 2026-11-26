import { describe, expect, it } from "vitest";
import { fitzpatrickTypes, onboardingSchema } from "./onboarding";

describe("onboarding — validation du profil persisté", () => {
  it("accepte un phototype I à VI et des noms nets", () => {
    for (const typePeau of fitzpatrickTypes) {
      const parsed = onboardingSchema.parse({
        nom: "  Moreau  ",
        prenom: "Camille",
        typePeau,
      });
      expect(parsed).toEqual({ nom: "Moreau", prenom: "Camille", typePeau });
    }
  });

  it("rejette un phototype inventé et des champs vides", () => {
    expect(
      onboardingSchema.safeParse({ nom: "Moreau", prenom: "Camille", typePeau: "VII" }).success,
    ).toBe(false);
    expect(onboardingSchema.safeParse({ nom: "", prenom: "Camille", typePeau: "II" }).success).toBe(
      false,
    );
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import {
  preferencesKey,
  readPreferences,
  writePreferences,
  type UiPreferences,
} from "./preferences";

const fallback: UiPreferences = {
  name: "Camille Moreau",
  skin: "Combination",
  picked: ["Hydration"],
};

describe("préférences d'interface", () => {
  beforeEach(() => localStorage.clear());

  it("persiste les préférences par utilisateur", () => {
    const prefs: UiPreferences = {
      name: "Camille Moreau",
      skin: "Dry",
      picked: ["Glow", "Hydration"],
    };

    writePreferences(5, prefs);

    expect(localStorage.getItem(preferencesKey(5))).toContain("Camille Moreau");
    expect(readPreferences(5, fallback)).toEqual(prefs);
    expect(readPreferences(6, fallback)).toEqual(fallback);
  });

  it("ignore un stockage corrompu ou des valeurs inconnues", () => {
    localStorage.setItem(preferencesKey(5), "{ pas du json");
    expect(readPreferences(5, fallback)).toEqual(fallback);

    localStorage.setItem(
      preferencesKey(5),
      JSON.stringify({ name: "", skin: "Inconnu", picked: ["Hydration", "Bogus"] }),
    );
    expect(readPreferences(5, fallback)).toEqual({
      name: fallback.name,
      skin: fallback.skin,
      picked: ["Hydration"],
    });
  });
});

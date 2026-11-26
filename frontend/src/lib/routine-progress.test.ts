import { describe, expect, it } from "vitest";
import { isRoutineComplete, toggleStepDone } from "./routine-progress";

describe("progression d'une routine", () => {
  it("marque toutes les étapes même avec des clics successifs", () => {
    const final = [0, 1, 2, 3].reduce(toggleStepDone, {});

    expect(final).toEqual({ 0: true, 1: true, 2: true, 3: true });
    expect(isRoutineComplete(final, 4)).toBe(true);
  });

  it("permet de décocher une étape sans toucher aux autres", () => {
    const done = { 0: true, 1: true, 2: false };

    expect(toggleStepDone(done, 1)).toEqual({ 0: true, 1: false, 2: false });
    expect(isRoutineComplete(toggleStepDone(done, 2), 3)).toBe(true);
  });

  it("ne considère pas une routine vide comme terminée", () => {
    expect(isRoutineComplete({}, 0)).toBe(false);
    expect(isRoutineComplete({}, 3)).toBe(false);
  });
});

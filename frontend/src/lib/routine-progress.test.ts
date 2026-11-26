import { describe, expect, it } from "vitest";
import {
  isRoutineComplete,
  ordersToDisplayProgress,
  todayIso,
  toggleStepDone,
  toggleStepOrder,
} from "./routine-progress";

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

  it("convertit les ordres persistés en cases cochées par position", () => {
    expect(ordersToDisplayProgress([1, 3, 3])).toEqual({ 0: true, 2: true });
    expect(isRoutineComplete(ordersToDisplayProgress([1, 2, 3]), 3)).toBe(true);
  });

  it("bascule un ordre métier sans doublon et de façon triée", () => {
    expect(toggleStepOrder([1, 2], 3)).toEqual([1, 2, 3]);
    expect(toggleStepOrder([1, 2, 3], 2)).toEqual([1, 3]);
  });

  it("produit une date UTC au format YYYY-MM-DD", () => {
    expect(todayIso(new Date("2026-11-26T23:30:00.000Z"))).toBe("2026-11-26");
  });
});

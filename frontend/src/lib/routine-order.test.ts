import { describe, expect, it } from "vitest";
import { reorderSteps } from "./routine-order";
import type { RoutineStep } from "./api";

const steps = (count: number): RoutineStep[] =>
  Array.from({ length: count }, (_, index) => ({
    order: index + 1,
    category: "serum",
    productName: `Étape ${index + 1}`,
    activeIngredient: "niacinamide",
    notes: "",
  }));

describe("drag-and-drop — ordre envoyé au backend", () => {
  it("déplace une étape et renumérote tous les ordres", () => {
    const reordered = reorderSteps(steps(3), 0, 2);
    expect(reordered.map((step) => step.productName)).toEqual(["Étape 2", "Étape 3", "Étape 1"]);
    expect(reordered.map((step) => step.order)).toEqual([1, 2, 3]);
  });

  it("ne modifie rien quand les indices sont invalides", () => {
    const original = steps(2);
    expect(reorderSteps(original, 0, 9)).toEqual(original);
    expect(reorderSteps(original, -1, 0)).toEqual(original);
  });
});

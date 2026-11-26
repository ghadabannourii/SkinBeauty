import type { RoutineStep } from "./api";

/**
 * Réordonne les étapes après un drag-and-drop et renumérote les `order`.
 * Le backend reçoit ensuite ce tableau via `PUT /routines/user/:id/steps` :
 * l'ordre affiché et l'ordre persisté restent donc identiques.
 */
export function reorderSteps(
  steps: RoutineStep[],
  fromIndex: number,
  toIndex: number,
): RoutineStep[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= steps.length ||
    toIndex >= steps.length
  ) {
    return steps.map((step, index) => ({ ...step, order: index + 1 }));
  }
  const reordered = [...steps];
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, moved);
  return reordered.map((step, index) => ({ ...step, order: index + 1 }));
}

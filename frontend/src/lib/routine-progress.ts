/** État local de progression d'un rituel AM/PM, indexé par position dans la liste. */
export type RoutineProgress = Record<number, boolean>;

/**
 * Inverse l'état d'une étape à partir de l'état précédent.
 *
 * La fonction doit être utilisée avec le setter fonctionnel de React :
 * `setDone(prev => toggleStepDone(prev, index))`. Avec un `done` capturé dans
 * le closure, plusieurs clics rapides se remplaçaient mutuellement et une
 * seule étape restait marquée comme faite.
 */
export function toggleStepDone(done: RoutineProgress, index: number): RoutineProgress {
  return { ...done, [index]: !done[index] };
}

/** Vrai quand chaque étape de la période affichée est marquée comme faite. */
export function isRoutineComplete(done: RoutineProgress, stepCount: number): boolean {
  return stepCount > 0 && Array.from({ length: stepCount }, (_, i) => !!done[i]).every(Boolean);
}

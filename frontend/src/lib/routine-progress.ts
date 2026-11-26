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

/**
 * Le contrat backend stocke des ORDRES d'étapes (`completedStepOrders`), pas des
 * positions dans un tableau. On doit convertir explicitement pour l'affichage.
 */
export function ordersToDisplayProgress(orders: number[]): RoutineProgress {
  return [...new Set(orders)].reduce<RoutineProgress>((acc, order) => {
    acc[order - 1] = true;
    return acc;
  }, {});
}

/** Inverse une étape identifiée par son ordre métier. */
export function toggleStepOrder(orders: number[], order: number): number[] {
  const set = new Set(orders);
  if (set.has(order)) set.delete(order);
  else set.add(order);
  return [...set].sort((a, b) => a - b);
}

/** Date UTC au format accepté par `POST /routines/user/:id/progress`. */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

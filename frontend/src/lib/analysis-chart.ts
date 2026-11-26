/** Point brut nécessaire au graphique d'évolution (aucune date synthétique). */
export interface AnalyseChartSource {
  score: number;
  agePeau: number;
  ageReel: number;
  dateAnalyse: string;
}

/** Point affiché : l'abscisse est la date réellement persistée par profil-ms. */
export interface AnalyseChartPoint {
  day: string;
  score: number;
  agePeau: number;
  ageReel: number;
}

/**
 * Construit la série temporelle à partir des analyses réelles.
 *
 * Les anciens libellés `J1..J7` étaient fabriqués à l'affichage et laissaient
 * croire à une chronologie quotidienne même quand les analyses dataient de
 * plusieurs semaines. Le tri explicite rend l'axe lisible indépendamment de
 * l'ordre de retour de l'API.
 */
export function buildAnalysisChartData(
  analyses: readonly AnalyseChartSource[],
  maxPoints = 7,
): AnalyseChartPoint[] {
  return [...analyses]
    .filter((a) => typeof a.dateAnalyse === "string" && a.dateAnalyse.trim() !== "")
    .sort((a, b) => a.dateAnalyse.localeCompare(b.dateAnalyse))
    .slice(-maxPoints)
    .map((a) => ({
      // `2026-11-26` -> `11-26`, l'année restant visible dans le tableau.
      day: a.dateAnalyse.slice(5),
      score: a.score,
      agePeau: a.agePeau,
      ageReel: a.ageReel,
    }));
}

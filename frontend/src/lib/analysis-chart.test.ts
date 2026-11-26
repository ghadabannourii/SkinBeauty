import { describe, expect, it } from "vitest";
import { buildAnalysisChartData } from "./analysis-chart";

describe("graphique d'évolution des analyses", () => {
  it("utilise les dates persistées au lieu de libellés J1..J7", () => {
    const points = buildAnalysisChartData([
      { score: 80, agePeau: 28, ageReel: 30, dateAnalyse: "2026-11-26" },
      { score: 70, agePeau: 31, ageReel: 30, dateAnalyse: "2026-10-02" },
    ]);

    expect(points).toEqual([
      { day: "10-02", score: 70, agePeau: 31, ageReel: 30 },
      { day: "11-26", score: 80, agePeau: 28, ageReel: 30 },
    ]);
    expect(points.some((p) => /^J\d+$/.test(p.day))).toBe(false);
  });

  it("exclut les analyses sans date et limite la série sans changer l'ordre", () => {
    const points = buildAnalysisChartData(
      [
        { score: 10, agePeau: 1, ageReel: 1, dateAnalyse: "" },
        { score: 20, agePeau: 2, ageReel: 2, dateAnalyse: "2026-01-01" },
        { score: 30, agePeau: 3, ageReel: 3, dateAnalyse: "2026-01-02" },
      ],
      1,
    );

    expect(points).toEqual([{ day: "01-02", score: 30, agePeau: 3, ageReel: 3 }]);
  });
});

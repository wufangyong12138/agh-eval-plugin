import { wilson95CI } from './stats.js';

export const LOW_SAMPLE_THRESHOLD = 30;

/**
 * Statistically honest leaderboard aggregation (mirrors engine.getLeaderboard):
 *  - cells are already latest-run per (model, benchmark),
 *  - Macro Avg only over benchmarks covered by EVERY model,
 *  - CI for the macro average via normal approx with a Wilson-width floor,
 *  - flags adjacent ranks whose CIs overlap as not distinguishable.
 * @param {Array<{targetId:string, benchmarkId:string, score:number, n:number, passed:number}>} cells
 */
export function computeLeaderboard(cells) {
  const cellMap = new Map(cells.map((c) => [`${c.targetId}::${c.benchmarkId}`, c]));
  const benchmarks = [...new Set(cells.map((c) => c.benchmarkId))].sort();
  const models = [...new Set(cells.map((c) => c.targetId))].sort();
  const commonBenchmarks = benchmarks.filter((b) => models.every((m) => cellMap.has(`${m}::${b}`)));

  const rows = models.map((targetId) => {
    const covered = benchmarks.filter((b) => cellMap.has(`${targetId}::${b}`)).length;
    if (commonBenchmarks.length === 0) {
      return { targetId, macro: null, ci: null, covered, minN: null };
    }
    const cc = commonBenchmarks.map((b) => cellMap.get(`${targetId}::${b}`));
    const k = cc.length;
    const macro = cc.reduce((a, c) => a + c.score, 0) / k;
    const variance = cc.reduce((a, c) => a + (c.score * (1 - c.score)) / Math.max(1, c.n), 0) / (k * k);
    const half = 1.96 * Math.sqrt(Math.max(variance, 0));
    const floor =
      cc.reduce((a, c) => {
        const ci = wilson95CI(c.passed, c.n) ?? { lo: 0, hi: 1 };
        return a + (ci.hi - ci.lo) / 2;
      }, 0) /
      (k * Math.sqrt(k));
    const h = Math.max(half, floor);
    return {
      targetId,
      macro,
      ci: { lo: Math.max(0, macro - h), hi: Math.min(1, macro + h) },
      covered,
      minN: Math.min(...cc.map((c) => c.n)),
    };
  });

  rows.sort((a, b) => {
    if (a.macro === null && b.macro !== null) return 1;
    if (b.macro === null && a.macro !== null) return -1;
    return (b.macro ?? 0) - (a.macro ?? 0) || b.covered - a.covered;
  });
  const ranked = rows.map((r, i) => {
    const next = rows[i + 1];
    const distinguishableFromNext = next && r.ci && next.ci ? r.ci.lo > next.ci.hi : null;
    return { ...r, rank: i + 1, distinguishableFromNext };
  });
  return { benchmarks, models, commonBenchmarks, ranked, cellMap };
}

import React from 'react';
import { useI18n } from '../../lib/i18n.js';

const h = React.createElement;

export function ScoreTrendSparkline({ runs, benchmarkLabel }) {
  const { t } = useI18n();
  // Never mix smoke or targeted subset reruns into a benchmark's longitudinal score trend
  const scored = [...runs]
    .filter((r) => typeof r.overallScore === 'number' && r.runType === 'full' && !r.parentRunId)
    .slice(0, 10)
    .reverse();
  if (scored.length < 2) return null;
  const w = 236;
  const ht = 42;
  const pad = 6;
  const stepX = (w - pad * 2) / Math.max(1, scored.length - 1);
  const pts = scored.map((r, i) => ({
    x: pad + i * stepX,
    y: ht - pad - r.overallScore * (ht - pad * 2),
    score: r.overallScore,
    runId: r.runId,
  }));
  const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const delta = pts[pts.length - 1].score - pts[0].score;
  const titleTxt = benchmarkLabel
    ? t('spark.benchmarkTrend', { label: benchmarkLabel })
    : t('spark.recentTrend', { n: scored.length });

  return h(
    'div',
    { className: 'ev-spark-box' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '11px', marginBottom: '4px' } },
      h('span', { style: { fontWeight: 600, color: 'var(--ev-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, titleTxt),
      h('span', { style: { fontWeight: 600, color: delta >= 0 ? 'var(--ev-ok)' : 'var(--ev-danger)', fontVariantNumeric: 'tabular-nums' } }, `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}%`),
    ),
    h(
      'svg',
      { width: '100%', height: ht, viewBox: `0 0 ${w} ${ht}`, style: { display: 'block' } },
      h('line', { x1: pad, y1: ht - pad, x2: w - pad, y2: ht - pad, stroke: 'var(--ev-border)', strokeWidth: 1 }),
      h('polyline', { fill: 'none', stroke: 'var(--ev-brand)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', points: poly }),
      ...pts.map((p, idx) =>
        h('circle', {
          key: p.runId,
          cx: p.x,
          cy: p.y,
          r: idx === pts.length - 1 ? 3.5 : 2.5,
          fill: idx === pts.length - 1 ? '#16a34a' : 'var(--ev-brand)',
        }),
      ),
    ),
  );
}

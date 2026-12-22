import React from 'react';
import { Button } from '../shared/Button.jsx';
import { Icon } from '../icons/Icon.js';
import { fmtMs } from '../../lib/stats.js';
import { useI18n } from '../../lib/i18n.js';

function fallbackLatencyHistogram(items) {
  const samples = (items ?? [])
    .filter((it) => typeof it?.latencyMs === 'number' && Number.isFinite(it.latencyMs) && it.latencyMs >= 0)
    .map((it) => ({ ms: it.latencyMs, passed: it.verdict === 'pass' }));
  if (!samples.length) return { sampleCount: 0, minMs: null, maxMs: null, p50Ms: null, p95Ms: null, buckets: [] };
  const sorted = samples.map((s) => s.ms).sort((a, b) => a - b);
  const minMs = sorted[0];
  const maxMs = sorted[sorted.length - 1];
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))];
  const edges =
    maxMs <= 300
      ? [
          { label: '<50ms', minMs: 0, maxMs: 50 },
          { label: '50–100ms', minMs: 50, maxMs: 100 },
          { label: '100–150ms', minMs: 100, maxMs: 150 },
          { label: '150–200ms', minMs: 150, maxMs: 200 },
          { label: '200–300ms', minMs: 200, maxMs: 301 },
        ]
      : maxMs <= 2000
      ? [
          { label: '<250ms', minMs: 0, maxMs: 250 },
          { label: '250–500ms', minMs: 250, maxMs: 500 },
          { label: '0.5–1s', minMs: 500, maxMs: 1000 },
          { label: '1–1.5s', minMs: 1000, maxMs: 1500 },
          { label: '1.5–2s', minMs: 1500, maxMs: 2001 },
        ]
      : maxMs <= 10000
        ? [
            { label: '<0.5s', minMs: 0, maxMs: 500 },
            { label: '0.5–1s', minMs: 500, maxMs: 1000 },
            { label: '1–2s', minMs: 1000, maxMs: 2000 },
            { label: '2–4s', minMs: 2000, maxMs: 4000 },
            { label: '4–6s', minMs: 4000, maxMs: 6000 },
            { label: '6–10s', minMs: 6000, maxMs: 10001 },
          ]
        : [
            { label: '<1s', minMs: 0, maxMs: 1000 },
            { label: '1–2s', minMs: 1000, maxMs: 2000 },
            { label: '2–5s', minMs: 2000, maxMs: 5000 },
            { label: '5–10s', minMs: 5000, maxMs: 10000 },
            { label: '10–20s', minMs: 10000, maxMs: 20000 },
            { label: '≥20s', minMs: 20000, maxMs: null },
          ];
  const buckets = edges.map((e, i) => ({ id: `b${i}`, ...e, count: 0, passed: 0, failed: 0 }));
  for (const s of samples) {
    const b = buckets.find((x) => s.ms >= x.minMs && (x.maxMs === null || s.ms < x.maxMs)) ?? buckets[buckets.length - 1];
    b.count += 1;
    if (s.passed) b.passed += 1;
    else b.failed += 1;
  }
  return { sampleCount: samples.length, minMs, maxMs, p50Ms: pct(0.5), p95Ms: pct(0.95), buckets };
}

/**
 * Single-run visual breakdown: Per-Tag Accuracy horizontal bar chart (clickable
 * to filter the case explorer server-side) and Latency Distribution histogram.
 */
export function ReportCharts({ report, tagSlices, casesItems, tagFilter, onSelectTag }) {
  const { t } = useI18n();
  const tagRows = React.useMemo(() => {
    const serverTags = report?.analytics?.tagBreakdown;
    const raw = Array.isArray(serverTags) && serverTags.length > 0 ? serverTags : tagSlices ?? [];
    return raw.slice(0, 12);
  }, [report, tagSlices]);

  const histogram = React.useMemo(() => {
    const serverHist = report?.analytics?.latencyHistogram;
    if (serverHist && serverHist.sampleCount > 0 && Array.isArray(serverHist.buckets) && serverHist.buckets.length > 0) {
      return serverHist;
    }
    return fallbackLatencyHistogram(casesItems);
  }, [report, casesItems]);

  const showTags = tagRows.length > 0;
  const showLatency = histogram.sampleCount > 0 && histogram.buckets.length > 0;
  if (!showTags && !showLatency) return null;

  const maxBucket = Math.max(1, ...histogram.buckets.map((b) => b.count));

  return (
    <section
      className={`ev-report-charts${showTags && showLatency ? '' : ' single'}`}
      aria-label={`${t('charts.tagAccuracyTitle')} & ${t('charts.latencyTitle')}`}
    >
      {showTags ? (
        <div className="ev-card ev-chart-card">
          <div className="ev-chart-card-head">
            <h3 className="ev-card-title">
              <Icon name="tags" size={15} />
              {t('charts.tagAccuracyTitle')}
            </h3>
            <div className="ev-chart-card-meta">
              {tagFilter ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="x"
                  onClick={() => onSelectTag('')}
                >
                  {t('charts.clearTag')}
                </Button>
              ) : (
                <span className="ev-chart-hint">{t('charts.tagClickHint')}</span>
              )}
            </div>
          </div>
          <div className="ev-tag-bars" role="list">
            {tagRows.map((row) => {
              const rate = row.total > 0 ? row.passed / row.total : 0;
              const pct = Math.round(rate * 100);
              const basePct = row.hasBase && row.total > 0 ? Math.round((row.basePassed / row.total) * 100) : null;
              const tone = pct >= 80 ? 'ok' : pct >= 50 ? 'mid' : 'low';
              const active = tagFilter === row.tag;
              const tip = `${row.tag}: ${pct}% (${row.passed}/${row.total})${basePct != null ? ` · ${t('charts.baselineMarker')} ${basePct}%` : ''}`;
              return (
                <div key={row.tag} role="listitem" className="ev-tag-bar-item">
                  <Button
                    variant="plain"
                    className={`ev-tag-bar-row${active ? ' active' : ''}`}
                    aria-pressed={active}
                    title={tip}
                    onClick={() => onSelectTag(active ? '' : row.tag)}
                  >
                    <span className="ev-tag-bar-name" title={row.tag}>{row.tag}</span>
                    <span className="ev-tag-bar-track" aria-hidden="true">
                      <i className={`ev-tag-bar-fill ${tone}`} style={{ width: `${pct}%` }} />
                      {basePct != null ? (
                        <b className="ev-tag-bar-base" style={{ left: `${basePct}%` }} />
                      ) : null}
                    </span>
                    <span className="ev-tag-bar-val">
                      <strong>{pct}%</strong>
                      <small>{`${row.passed}/${row.total}`}</small>
                    </span>
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {showLatency ? (
        <div className="ev-card ev-chart-card">
          <div className="ev-chart-card-head">
            <h3 className="ev-card-title">
              <Icon name="timer" size={15} />
              {t('charts.latencyTitle')}
            </h3>
            <span className="ev-chart-hint">
              {t('charts.latencyRange', {
                min: fmtMs(histogram.minMs),
                max: fmtMs(histogram.maxMs),
                n: histogram.sampleCount,
              })}
            </span>
          </div>
          <div className="ev-hist-plot" role="img" aria-label={`${t('charts.latencyTitle')}: P50 ${fmtMs(histogram.p50Ms)}, P95 ${fmtMs(histogram.p95Ms)}`}>
            {histogram.buckets.map((b) => {
              const heightPct = b.count > 0 ? Math.max(8, Math.round((b.count / maxBucket) * 100)) : 0;
              const passShare = b.count > 0 ? (b.passed / b.count) * 100 : 0;
              const failShare = b.count > 0 ? (b.failed / b.count) * 100 : 0;
              const tip = `${b.label}: ${b.count} (${t('charts.passed')} ${b.passed}, ${t('charts.failed')} ${b.failed})`;
              return (
                <div key={b.id} className="ev-hist-col" title={tip}>
                  <div className="ev-hist-bar-wrap">
                    {b.count > 0 ? (
                      <div className="ev-hist-bar" style={{ height: `${heightPct}%` }}>
                        <span className="ev-hist-count">{b.count}</span>
                        <div className="ev-hist-bar-fill">
                          {b.failed > 0 ? <i className="fail" style={{ height: `${failShare}%` }} /> : null}
                          {b.passed > 0 ? <i className="pass" style={{ height: `${passShare}%` }} /> : null}
                        </div>
                      </div>
                    ) : (
                      <div className="ev-hist-bar empty" />
                    )}
                  </div>
                  <span className="ev-hist-label" title={b.label}>{b.label}</span>
                </div>
              );
            })}
          </div>
          <div className="ev-hist-legend">
            <span><i className="pass" />{t('charts.passed')}</span>
            <span><i className="fail" />{t('charts.failed')}</span>
            <span className="ev-hist-percentiles">
              {`P50 ${fmtMs(histogram.p50Ms)} · P95 ${fmtMs(histogram.p95Ms)}`}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}

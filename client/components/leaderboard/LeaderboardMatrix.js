import { Button } from '../shared/Button.jsx';
import React from 'react';
import { fmtPct } from '../../lib/stats.js';
import { computeLeaderboard, LOW_SAMPLE_THRESHOLD } from '../../lib/leaderboard.js';
import { useI18n } from '../../lib/i18n.js';
import { Icon } from '../icons/Icon.js';
import { Podium } from './Podium.jsx';

const h = React.createElement;

const scoreBg = (s) => (s >= 0.8 ? 'var(--ev-ok-bg)' : s >= 0.5 ? 'var(--ev-warn-bg)' : 'var(--ev-subtle)');
const ciText = (ci) => (ci ? `${fmtPct(ci.lo, 0)}–${fmtPct(ci.hi, 0)}` : '—');

export function LeaderboardMatrix({
  leaderboardRows, targets = [], historyBenchmarkFilter, includeSmoke, excludedSmoke,
  onToggleSmoke, onSelectRun, onClose, onLaunch, onClearFilters,
}) {
  const { t } = useI18n();
  const [showMethod, setShowMethod] = React.useState(false);
  const methodId = React.useId();
  const empty = !leaderboardRows.length;
  const canPreview = !includeSmoke && excludedSmoke > 0;
  const scope = historyBenchmarkFilter === 'all' ? t('board.allBenchmarks') : historyBenchmarkFilter;
  return (
    <section className="ev-lb" aria-label={t('board.title')}>
      <div className="ev-lb-head">
        <div className="ev-lb-heading">
          <h2>{t('board.title')}</h2>
          <div className="ev-lb-scope">
            <span>{scope}</span>
            <span>{includeSmoke ? t('board.previewMode') : t('board.fullOnly')}</span>
            <Button variant="plain" className="ev-lb-info" aria-label={t('board.method')}
              title={t('board.method')} aria-expanded={showMethod} aria-controls={methodId}
              onClick={() => setShowMethod(!showMethod)}>
              <Icon name="info" size={15}/>
            </Button>
          </div>
        </div>
        <div className="ev-lb-actions">
          {(includeSmoke || (!empty && canPreview)) && (
            <Button variant="plain" className="ev-lb-toggle" role="switch" aria-checked={includeSmoke}
              title={t('board.smokeTitle')} onClick={onToggleSmoke}>
              <span aria-hidden="true"/>{t('board.includeSmoke')}
            </Button>
          )}
          <Button icon="arrow-right" size="sm" className="ev-lb-back" onClick={onClose}>
            {t('board.backToReport')}
          </Button>
        </div>
      </div>
      <div className="ev-lb-method" hidden={!showMethod} id={methodId}>
        <strong>{t('board.method')}</strong>
        <p>{t('board.methodDetail')}</p>
      </div>
      {empty ? (
        <div className="ev-card ev-lb-empty">
          <div className="ev-lb-center">
            <Podium/>
            <h3>{t(onClearFilters ? 'board.filtered' : 'board.empty')}</h3>
            <p>{t(onClearFilters ? 'board.filteredHint' : 'board.emptyHint')}</p>
            {onClearFilters ? (
              <Button icon="x" variant="primary" onClick={onClearFilters}>
                {t('runs.clearFilter')}
              </Button>
            ) : (
              <Button endIcon="arrow-right" variant="primary" onClick={onLaunch}>
                {t('board.setup')}</Button>
            )}
          </div>
          {canPreview && (
            <div className="ev-lb-preview">
              <span className="ev-lb-flask"><Icon name="flask-conical" size={18}/></span>
              <div>
                <strong>{t(excludedSmoke === 1 ? 'board.oneSmoke' : 'board.manySmoke', { n: excludedSmoke })}</strong>
                <p>{t('board.smokeNote')}</p>
              </div>
              <Button icon="eye" size="sm" onClick={onToggleSmoke}>
                {t('board.preview')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <LeaderboardResults leaderboardRows={leaderboardRows} targets={targets} includeSmoke={includeSmoke} onSelectRun={onSelectRun}/>
      )}
    </section>
  );
}

function LeaderboardResults({ leaderboardRows, targets = [], includeSmoke, onSelectRun }) {
  const { t } = useI18n();
  const { benchmarks, commonBenchmarks, ranked, cellMap } = computeLeaderboard(leaderboardRows);
  const labelForTarget = (id) => targets.find((x) => x.targetId === id)?.displayName || id;
  const lowCells = leaderboardRows.filter((c) => c.n < LOW_SAMPLE_THRESHOLD).length;
  const warnings = [];
  if (includeSmoke) warnings.push(t('board.warnSmoke'));
  if (ranked.length > 1 && commonBenchmarks.length === 0) warnings.push(t('board.warnNoCommon'));
  if (lowCells > 0) warnings.push(t('board.warnLowSample', { n: lowCells, threshold: LOW_SAMPLE_THRESHOLD }));
  if (ranked.some((r) => r.distinguishableFromNext === false)) warnings.push(t('board.warnOverlap'));

  return h(
    'div',
    { className: 'ev-card' },
    warnings.length
      ? h(
          'div',
          { className: 'ev-banner warn', style: { marginBottom: '12px', display: 'block', fontSize: '12px' } },
          warnings.map((w) => h('div', { key: w }, `· ${w}`)),
        )
      : null,
    h(
      'div',
      { className: 'ev-lb-matrix' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--ev-border)', background: 'var(--ev-subtle)', fontSize: '12px', gap: '8px', flexWrap: 'wrap' } },
        h('strong', null, t('board.matrixTitle', { models: ranked.length, benchmarks: benchmarks.length, common: commonBenchmarks.length })),
        h('span', { style: { color: 'var(--ev-muted)', fontSize: '11px' } }, t('board.clickCellHint')),
      ),
      h(
        'div',
        { className: 'ev-lb-scroll', tabIndex: 0, role: 'region', 'aria-label': t('board.title') },
        h(
          'table',
          { className: 'ev-table', style: { marginBottom: 0 } },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', { style: { whiteSpace: 'nowrap' } }, t('board.colRankModel')),
              ...benchmarks.map((b) =>
                h('th', { key: b, style: { textAlign: 'center', whiteSpace: 'nowrap' }, title: commonBenchmarks.includes(b) ? t('board.colCommonTip') : t('board.colNonCommonTip') }, commonBenchmarks.includes(b) ? b : `${b} *`),
              ),
              h('th', { style: { textAlign: 'center', whiteSpace: 'nowrap' } }, t('board.colMacro')),
            ),
          ),
          h(
            'tbody',
            null,
            ranked.map((r) =>
              h(
                'tr',
                { key: r.targetId },
                h(
                  'td',
                  { className: 'ev-mono ev-lb-model', title: labelForTarget(r.targetId) },
                  `#${r.rank} ${labelForTarget(r.targetId)}`,
                  r.distinguishableFromNext === false ? h('span', { style: { color: 'var(--ev-muted)', fontWeight: 400 }, title: t('board.overlapTip') }, ' ≈') : null,
                ),
                ...benchmarks.map((b) => {
                  const cell = cellMap.get(`${r.targetId}::${b}`);
                  if (!cell) return h('td', { key: b, style: { textAlign: 'center', color: 'var(--ev-faint)' } }, '—');
                  const low = cell.n < LOW_SAMPLE_THRESHOLD;
                  const cellTip = t('board.cellTip', { runId: cell.runId, runType: cell.runType, n: cell.n, ci: ciText(cell.ci), count: cell.runCount });
                  return h(
                    'td',
                    {
                      key: b,
                      style: { textAlign: 'center', padding: '4px' },
                    },
                    h(
                      Button,
                      {
                        variant: 'plain',
                        className: 'ev-lb-cell-btn',
                        style: { '--score-bg': scoreBg(cell.score) },
                        title: cellTip,
                        'aria-label': `${labelForTarget(r.targetId)} · ${b} · ${fmtPct(cell.score, 1)} (n=${cell.n})`,
                        onClick: () => onSelectRun(cell.runId),
                      },
                      h('div', { className: 'ev-mono', style: { fontWeight: 700 } }, fmtPct(cell.score, 1)),
                      h('div', { style: { fontSize: '10.5px', color: 'var(--ev-muted)' } }, `n=${cell.n}${low ? ' ⚠' : ''} · ${ciText(cell.ci)}`),
                    ),
                  );
                }),
                h(
                  'td',
                  { style: { textAlign: 'center' } },
                  r.macro === null
                    ? h('span', { style: { color: 'var(--ev-faint)' } }, 'N/A')
                    : h(
                        React.Fragment,
                        null,
                        h('span', { className: `ev-badge ${r.macro >= 0.8 ? 'pass' : r.macro >= 0.5 ? 'error' : 'fail'}` }, fmtPct(r.macro, 1)),
                        h('div', { style: { fontSize: '10.5px', color: 'var(--ev-muted)', marginTop: '2px' } }, `95% CI ${ciText(r.ci)}`),
                      ),
                ),
              ),
            ),
          ),
        ),
      ),
      benchmarks.length > commonBenchmarks.length
        ? h('div', { style: { fontSize: '11px', color: 'var(--ev-muted)', padding: '8px 14px', borderTop: '1px solid var(--ev-border)' } }, t('board.footnote'))
        : null,
    ),
  );
}

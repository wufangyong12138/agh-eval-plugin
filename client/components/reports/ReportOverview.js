import { Button } from '../shared/Button.jsx';
import { DropdownMenu } from '../shared/DropdownMenu.jsx';
import { Dropdown } from '../shared/Dropdown.jsx';
import { Input, NumberInput } from '../shared/Input.jsx';
import {Icon} from '../icons/Icon.js'
import React from 'react';
import { evaluateReleaseGates, fmtMs, fmtPct, fmtTime, fmtUsd, statusBadgeClass, wilson95CI } from '../../lib/stats.js';
import { RunDetails } from './RunDetails.jsx';
import { SavedRunComparison } from './SavedRunComparison.jsx';
import { PlainVerdictStrip } from './PlainVerdictStrip.js';
import { ReportCharts } from './ReportCharts.jsx';
import { useI18n } from '../../lib/i18n.js';
import { parseModelOutput } from '../../lib/thinkingParser.js';

const h = React.createElement;
const glyph=(name,size=15)=>h(Icon,{name,size});
function MiniRing({value}){
 const x=Number.isFinite(value)?Math.max(0,Math.min(value,1)):0
 return <svg className="ev-kpi-ring" viewBox="0 0 44 44" aria-hidden="true">
   <circle cx="22" cy="22" r="18.5" fill="none" stroke="var(--ev-track)" strokeWidth="4.5"/>
   <circle cx="22" cy="22" r="18.5" transform="rotate(-90 22 22)" fill="none" stroke="var(--ev-accent)" strokeWidth="4.5" strokeLinecap={x?'round':'butt'} pathLength="100" strokeDasharray={x*100+' 100'}/>
 </svg>
}


export function ReportOverview({
  report,
  runs,
  benchmarks = [],
  casesItems = [],
  trainingRecord,
  gatePolicy,
  onUpdateGatePolicy,
  memoryCard,
  tagSlices,
  tagFilter,
  onSelectTag,
  targets,
  querySavedReport,
  busy,
  onQuickLaunch,
  onUseAsBaselineForAb,
  onExportHtml,
  onCopyLink,
  onCopyTriagePrompt,
  onTriageInChat,
  onRegrade,
  onRerunFailed,
  onExportSft,
  onExportTraces,
  onExportCsv,
  onExportMarkdown,
  onExportCiGateJson,
  onReconcile,
  reviewDecision,
  setReviewDecision,
  reviewerName,
  setReviewerName,
  reviewComment,
  setReviewComment,
  onSubmitReview,
}) {
  const { locale, t } = useI18n();
  const [showGates, setShowGates] = React.useState(false);
  const [showReview, setShowReview] = React.useState(false);

  const decisionLabel = (decision) =>
    decision === 'approved'
      ? t('report.reviewOptApproved')
      : decision === 'needs_recheck'
        ? t('report.reviewOptRecheck')
        : decision === 'continue_training'
          ? t('report.reviewOptContinue')
          : decision;

  const reasoningInfo = React.useMemo(() => {
    if (!report?.candidate) return null;
    const runMeta = runs.find((r) => r.runId === report.runId);
    const inf = report.inferenceParams ?? runMeta?.inferenceParams ?? {};
    const currentMaxTokens = Number(inf.maxTokens) || 2048;
    const suggestedMaxTokens = currentMaxTokens >= 8192 ? Math.min(32768, currentMaxTokens * 2) : 8192;
    const alreadyNoThink = String(inf.systemPrompt ?? '').includes('/no_think');
    const thinkingCases = (casesItems ?? []).filter((it) => parseModelOutput(it?.responsePreview).hasThinking).length;
    const hasBm = benchmarks.some((b) => b.versionId === report.benchmarkVersionId);
    const hasCand = (targets ?? []).some((x) => x.targetId === report.candidate.targetId);
    return {
      thinkingCases,
      currentMaxTokens,
      suggestedMaxTokens,
      alreadyNoThink,
      canQuickLaunch: hasBm && hasCand,
    };
  }, [report, runs, benchmarks, targets, casesItems]);

  if (!report || !report.candidate) return null;
  const c = report.candidate;
  const ab = report.abComparison;
  const fb = c.failureBreakdown ?? { model_wrong: 0, request_failed: 0, grader_error: 0, evidence_missing: 0 };
  const totalFail = fb.model_wrong + fb.request_failed + fb.grader_error + fb.evidence_missing;
  const gateRes = evaluateReleaseGates(report, gatePolicy, locale);
  const ci = wilson95CI(c.passedCases, c.totalCases);

  const statusKey = `status.${report.status}`;
  const statusLabel = t(statusKey) === statusKey ? report.status : t(statusKey);

  return h(
    'div',
    { className: 'ev-run-overview' },
    // Clean Executive Header
    h(
      'div',
      { className: 'ev-report-top' },
      h(
        'div',
        { style: { minWidth: 0 } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('h2', { className: 'ev-report-title' }, report.benchmarkId),
          h('span', { className: `ev-badge ${statusBadgeClass(report.status)}` }, statusLabel),
          report.compareMode === 'ab' ? h('span', { className: 'ev-badge info' }, t('report.compareAb')):null,
          report.runType === 'smoke' ? h('span', { className: 'ev-badge neutral' }, t('report.smokeBadge')) : null,
        ),
        h(
          'div',
          { className: 'ev-report-meta' },
          glyph('box',14), h('span',null,c.displayName||c.targetId),
          report.baseline ? t('report.metaBaseline', { name: report.baseline.displayName }) : '',
          h('i',{className:'ev-separator'}),h('span',{className:'ev-mono'},report.runId),
        ),
      ),
      h(
        'div',
        { className:'ev-report-actions' },
        h(Button, { variant: 'primary', size: 'sm', icon: 'git-compare-arrows', onClick: onUseAsBaselineForAb }, t('report.btnCompareAb')),
        totalFail > 0 && onTriageInChat
          ? h(Button, { size: 'sm', icon: 'sparkles', className: 'ev-report-triage', onClick: onTriageInChat }, t('report.btnTriageChat'))
          : null,
        h(
          Button,
          { size: 'sm', icon: 'message-square', 'aria-expanded': showReview, onClick: () => setShowReview((v) => !v) },
          report.reviews?.length ? t('report.btnReviews', { n: report.reviews.length }) : t('report.btnSubmitReview'),
        ),
        <RunMenu exportMenu title={t('report.btnExportHtml')} actions={[
          ['file-text',locale==='zh-CN'?'完整报告':'Full report',onExportHtml,'HTML'],
          ['file-code',locale==='zh-CN'?'报告摘要':'Report summary',onExportMarkdown,'MD'],
          ['table',locale==='zh-CN'?'用例明细':'Case details',onExportCsv,'CSV'],
          totalFail>0&&['circle-x',locale==='zh-CN'?'失败用例':'Failed cases',onExportSft,'JSONL'],
          onExportTraces&&['workflow',locale==='zh-CN'?'追踪记录':'Audit traces',onExportTraces,'JSONL',busy],
          ['shield-check',locale==='zh-CN'?'门禁结果':'Gate results',onExportCiGateJson,'JSON'],
        ]}/>,
        <RunMenu title={t('report.btnMore')} actions={[
          ['link',t('report.moreCopyLink'),onCopyLink],
          ['message-square-text',t('report.moreCopyTriage'),onCopyTriagePrompt],
          ['refresh-cw',t('report.moreRegrade'),onRegrade,null,busy],
          totalFail>0&&['repeat',t('report.moreRerunFailed'),onRerunFailed,null,busy],
        ]}/>,
      ),
    ),

    // On-Demand Inline Review Panel
    showReview
      ? h(
          'div',
          { className: 'ev-gate-drawer ev-review-panel' },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '10px' } },
            h('strong', { style: { fontSize: '13px' } }, t('report.reviewTitle')),
            h(Button, { icon: 'chevron-up', size: 'sm', onClick: () => setShowReview(false) }, t('common.collapse')),
          ),
          report.reviews?.length
            ? h(
                'div',
                { style: { marginBottom: '10px' } },
                report.reviews.map((rv) =>
                  h(
                    'div',
                    { key: rv.reviewId, className: 'ev-review-item' },
                    h(
                      'div',
                      { style: { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: '8px', marginBottom: '2px' } },
                      h('span', null, h('strong', null, rv.reviewer), ` · ${decisionLabel(rv.decision)}`),
                      h('span', { style: { color: 'var(--ev-faint)' } }, fmtTime(rv.createdAt)),
                    ),
                    h('div', { style: { color: 'var(--ev-muted)' } }, rv.comment || t('report.reviewNoComment')),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'ev-grid-2', style: { marginBottom: '8px' } },
            <Dropdown aria-label={locale === 'zh-CN' ? '审核决定' : 'Review decision'}
              value={reviewDecision} onValueChange={setReviewDecision} options={[
                { value: 'approved', label: t('report.reviewOptApproved') },
                { value: 'needs_recheck', label: t('report.reviewOptRecheck') },
                { value: 'continue_training', label: t('report.reviewOptContinue') },
              ]}/>,
            h(Input, { value: reviewerName, onChange: (e) => setReviewerName(e.target.value), 'aria-label': t('report.reviewReviewerPh'), placeholder: t('report.reviewReviewerPh') }),
          ),
          h(
            'div',
            { className: 'ev-review-comment' },
            h(Input, { style: { flex: 1 },
              value: reviewComment,
              onChange: (e) => setReviewComment(e.target.value),
              'aria-label': t('report.reviewCommentPh'), placeholder: t('report.reviewCommentPh'),
            }),
            h(Button, { variant: 'primary', icon: 'check', size: 'sm', disabled: busy, onClick: onSubmitReview }, t('report.reviewSave')),
          ),
        )
      : null,

    // Critical-only recovery / abort banner
    report.status === 'failed' && report.failureReason
      ? h(
          'div',
          { className: 'ev-banner danger', style: { marginBottom: '12px' } },
          h(
            'div',
            null,
            h('strong', null, t('report.failedTitle')),
            h('div', { style: { fontSize: '12px', marginTop: '2px' } }, report.failureReason),
          ),
        )
      : null,
    report.status === 'paused_unknown'
      ? h(
          'div',
          { className: 'ev-banner warn', style: { marginBottom: '12px' } },
          h(
            'div',
            { style: { flex: '1 1 280px' } },
            h('strong', null, t('report.pausedTitle')),
            h('div', { style: { fontSize: '12px', marginTop: '2px' } }, t('report.pausedDesc')),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '6px' } },
            h(Button, { variant: 'primary', size: 'sm', disabled: busy, onClick: () => onReconcile('retry_new_attempt') }, t('report.reconcileRetry')),
            h(Button, { size: 'sm', disabled: busy, onClick: () => onReconcile('mark_missing') }, t('report.reconcileMissing')),
          ),
        )
      : null,

    // Single Unified Executive Summary + Gate Trigger + Smart Reasoning Actions
    h(PlainVerdictStrip, {
      report,
      gateRes,
      showGates,
      onToggleGates: () => setShowGates((v) => !v),
      reasoningInfo,
      busy,
      onQuickLaunch,
    }),

    // On-Demand Expandable Gate Breakdown & Policy Editor (zero visual noise by default)
    showGates
      ? h(
          'div',
          { className: 'ev-gate-drawer' },
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' } },
            ...gateRes.gates.map((g) =>
              h(
                'span',
                { key: g.id, className: `ev-badge ${g.ok ? 'pass' : 'fail'}` },
                `${g.ok ? t('report.gatePassed') : t('report.gateFailed')} · ${g.label} (${g.detail})`,
              ),
            ),
          ),
          h(
            'div',
            { className: 'ev-gate-heading' },
            h('strong', null, t('report.gateThresholds')),
            h(Button, { icon: 'refresh-cw', size: 'sm', onClick: () => onUpdateGatePolicy({ minAccuracyPct: 80, maxTruncationPct: 2, maxRegressions: 0, abRelativeGate: true }) }, t('report.gateReset')),
          ),
          h(
            'div',
            { className: 'ev-gate-fields' },
            h(NumberInput, {
              label: t('report.gateMinAcc'), value: gatePolicy.minAccuracyPct, min: 0, max: 100,
              onValueChange: value => onUpdateGatePolicy({ minAccuracyPct: Number(value) || 0 }),
            }),
            h(NumberInput, {
              label: t('report.gateMaxTrunc'), value: gatePolicy.maxTruncationPct, min: 0, max: 100,
              onValueChange: value => onUpdateGatePolicy({ maxTruncationPct: Number(value) || 0 }),
            }),
            h(NumberInput, {
              label: t('report.gateMaxReg'), value: gatePolicy.maxRegressions, min: 0, max: 100,
              onValueChange: value => onUpdateGatePolicy({ maxRegressions: Number(value) || 0 }),
            }),
          ),
        )
      : null,

    // Spacious 4-KPI Grid (clean tabular numerals, localized labels)
    h(
      'div',
      { className: 'ev-kpi-grid' },
      h(
        'div',
        { className: 'ev-kpi' },
        h('div', { className: 'ev-kpi-label' }, glyph('target'), ab ? t('report.kpiCandAcc') : t('report.kpiOverallAcc')),
        h('div', { className: 'ev-kpi-val' }, fmtPct(c.overallScore, 1)),h(MiniRing,{value:c.overallScore}),
        h(
          'div',
          { className: 'ev-kpi-sub' },
          t('report.kpiPassedSub', {
            passed: c.passedCases,
            total: c.totalCases,
            ci: ab&&ci ? ` · CI ${fmtPct(ci.lo, 0)}–${fmtPct(ci.hi, 0)}` : '',
          }),
        ),
      ),
      ab && report.baseline
        ? h(
            'div',
            { className: 'ev-kpi' },
            h('div', { className: 'ev-kpi-label' },glyph('git-compare-arrows'),t('report.kpiBaseAcc')),
            h('div', { className: 'ev-kpi-val' }, fmtPct(report.baseline.overallScore, 1)), h(MiniRing,{value:report.baseline.overallScore}),
            h(
              'div',
              { className: 'ev-kpi-sub' },
              t('report.kpiBaseSub', {
                sign: (ab.pairedDelta ?? 0) >= 0 ? '+' : '',
                delta: fmtPct(ab.pairedDelta ?? 0, 1),
                wins: ab.wins,
                ties: ab.ties,
                losses: ab.losses,
              }),
            ),
          )
        : h(
            'div',
            { className: 'ev-kpi' },
            h('div', { className: 'ev-kpi-label' },glyph('chart-no-axes-column'), t('report.kpiCiLabel')),
            h('div', { className: 'ev-kpi-val', style: { fontSize: '20px' } }, ci ? `${fmtPct(ci.lo, 1)} – ${fmtPct(ci.hi, 1)}` : fmtPct(c.validGradedScore, 1)),
            h(
              'div',
              { className: 'ev-kpi-sub' },
              c.gradedCases < c.totalCases
                ? t('report.kpiValidGraded', { graded: c.gradedCases, total: c.totalCases })
                : t('report.kpiWilson', { n: c.totalCases }),
            ),
          ),
      h(
        'div',
        { className: 'ev-kpi' },
        h('div', { className: 'ev-kpi-label' },glyph('circle-check'), t('report.kpiCompletion')),
        h('div', { className: 'ev-kpi-val' }, fmtPct(c.completionRate, 0)),
        h(
          'div',
          { className: 'ev-kpi-sub' },
          t('report.kpiTrunc', { pct: fmtPct(c.truncationRate, 1) }),
          typeof c.avgOutputChars === 'number'
            ? t('report.kpiAvgChars', {
                cand: c.avgOutputChars,
                base: typeof report.baseline?.avgOutputChars === 'number' ? ` vs ${report.baseline.avgOutputChars}` : '',
              })
            : '',
        ),
      ),
      h(
        'div',
        { className: 'ev-kpi' },
        h('div', { className: 'ev-kpi-label' },glyph('timer'), t('report.kpiLatency')),
        h('div', { className: 'ev-kpi-val' }, fmtMs(c.latencyMs?.p50)),
        h(
          'div',
          { className: 'ev-kpi-sub' },
          `P95 ${fmtMs(c.latencyMs?.p95)}${c.totalCostMicroUsd ? ` · ${fmtUsd(c.totalCostMicroUsd)}` : ''}`,
        ),
      ),
    ),

    // Per-Tag Accuracy & Latency Distribution Bar Charts (P1-A)
    h(ReportCharts, {
      report,
      tagSlices,
      casesItems,
      tagFilter,
      onSelectTag,
    }),

    <RunTools key={report.runId} report={report} runs={runs} targets={targets}
      memoryCard={memoryCard} querySavedReport={querySavedReport}/>,
  );
}

function RunTools({ report, runs, targets, memoryCard, querySavedReport }) {
  const { isEn } = useI18n();
  const [panel, setPanel] = React.useState('');
  const panelId = React.useId();
  const run = runs.find(item => item.runId === report.runId) ?? report;
  const peers = runs.filter(item => item.runId !== report.runId &&
    (item.benchmarkId ? item.benchmarkId === report.benchmarkId : item.benchmarkVersionId === report.benchmarkVersionId) &&
    Number.isFinite(item.overallScore));

  function toggle(id, icon, title) {
    const active = panel === id;
    return (
      <Button variant="plain" className={'ev-run-toggle ev-toggle-' + id}
        aria-expanded={active} aria-controls={active ? panelId : undefined}
        onClick={() => setPanel(active ? '' : id)}>
        <Icon name={icon} size={15}/>{title}
        {id === 'compare' && peers.length > 0 && <span className="ev-run-count">{peers.length}</span>}
        <Icon name="chevron-down" size={14}/>
      </Button>
    );
  }

  return (
    <div className="ev-run-tools">
      <div className="ev-run-toggles">
        {toggle('compare', 'git-compare-arrows', isEn ? 'Compare saved runs' : '对比已保存的评测')}
        {toggle('details', 'clipboard-list', isEn ? 'Run details' : '运行详情')}
      </div>
      {panel && <div className="ev-run-panel" id={panelId}>
        {panel === 'compare'
          ? <SavedRunComparison report={report} run={run} peers={peers} targets={targets} querySavedReport={querySavedReport}/>
          : <RunDetails report={report} run={run} memoryCard={memoryCard}/>}
      </div>}
    </div>
  );
}

function RunMenu({ exportMenu = false, title, actions }) {
  return (
    <DropdownMenu actions label={title} iconOnly={!exportMenu} panelClassName="ev-more-pop"
      className={'ev-more-menu ' + (exportMenu ? 'ev-export-menu' : 'ev-actions-menu')}
      trigger={exportMenu ? <><Icon name="download" size={14}/>{title}<Icon name="chevron-down" size={14}/></>
        : <Icon name="ellipsis" size={18}/>}>
      {close => actions.filter(Boolean).map(([name, text, run, ext, disabled]) => (
        <Button variant="plain" role="menuitem" className="ev-more-item" key={name} disabled={disabled}
          onClick={() => { close(); run(); }}>
          <Icon name={name} size={15}/>{text}{ext && <span>{ext}</span>}
        </Button>
      ))}
    </DropdownMenu>
  );
}

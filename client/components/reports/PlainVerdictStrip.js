import { Button } from '../shared/Button.jsx';
import {Icon} from '../icons/Icon.js'
import React from 'react';
import { exactSignTestPValue, fmtPct } from '../../lib/stats.js';
import { useI18n } from '../../lib/i18n.js';

const h = React.createElement;

/**
 * Plain-language human takeaway at the top of a report: answers "How did the model perform,
 * and can I trust this number?" before exposing statistical/engineering details below.
 */
export function PlainVerdictStrip({
  report,
  gateRes,
  showGates,
  onToggleGates,
  reasoningInfo,
  busy = false,
  onQuickLaunch,
}) {
  const { t } = useI18n();
  if (!report || !report.candidate) return null;
  const c = report.candidate;
  const n = c.totalCases ?? 0;
  const trunc = c.truncationRate ?? 0;
  const ab = report.abComparison;

  let tone = 'info';
  let headline = '';
  let advice = '';

  if (report.status === 'cancelled') {
    tone = 'warn';
    headline = t('verdict.cancelledHeadline', { passed: c.passedCases ?? 0, total: n, score: fmtPct(c.overallScore, 1) });
    advice = t('verdict.cancelledAdvice');
  } else if (report.status === 'failed') {
    tone = 'danger';
    headline = t('verdict.failedHeadline', { passed: c.passedCases ?? 0, total: n, score: fmtPct(c.overallScore, 1) });
    advice = t('verdict.failedAdvice');
  } else if (report.status === 'degraded' || report.reportCompleteness === 'summary_only') {
    tone = 'warn';
    headline = t('verdict.degradedHeadline', { passed: c.passedCases ?? 0, total: n, score: fmtPct(c.overallScore, 1) });
    advice = t('verdict.degradedAdvice');
  } else if (trunc > 0.02) {
    tone = 'danger';
    headline = t('verdict.truncHeadline', { pct: fmtPct(trunc, 1) });
    advice = t('verdict.truncAdvice');
  } else if (ab && report.baseline) {
    const delta = ab.pairedDelta ?? 0;
    const pVal = exactSignTestPValue(ab.wins ?? 0, ab.losses ?? 0);
    const sig = pVal < 0.05 && n >= 20;
    const sign = delta >= 0 ? '+' : '';
    if (delta > 0 && sig) {
      tone = 'ok';
      headline = t('verdict.abWinHeadline', { sign, delta: fmtPct(delta, 1), wins: ab.wins, ties: ab.ties, losses: ab.losses, pVal: pVal.toFixed(4) });
      advice = ab.regressionCaseIds?.length
        ? t('verdict.abWinAdviceReg', { n: ab.regressionCaseIds.length })
        : t('verdict.abWinAdviceClean');
    } else if (delta < 0 && sig) {
      tone = 'danger';
      headline = t('verdict.abLossHeadline', { delta: fmtPct(delta, 1), wins: ab.wins, losses: ab.losses, pVal: pVal.toFixed(4) });
      advice = t('verdict.abLossAdvice');
    } else {
      tone = 'warn';
      headline = t('verdict.abTieHeadline', { sign, delta: fmtPct(delta, 1), wins: ab.wins, ties: ab.ties, losses: ab.losses, pVal: pVal.toFixed(3), n });
      advice = n < 30 ? t('verdict.abTieAdviceSmall') : t('verdict.abTieAdviceNormal');
    }
  } else if (report.runType === 'smoke') {
    tone = 'info';
    headline = t('verdict.smokeHeadline', { passed: c.passedCases, total: n, score: fmtPct(c.overallScore, 1) });
    advice = t('verdict.smokeAdvice');
  } else {
    tone = c.overallScore >= 0.8 ? 'ok' : c.overallScore >= 0.5 ? 'info' : 'warn';
    headline = t('verdict.fullHeadline', { total: n, score: fmtPct(c.overallScore, 1), passed: c.passedCases });
    advice = t('verdict.fullAdvice');
  }

  const lenCollapsed =
    ab &&
    typeof ab.lengthRatio === 'number' &&
    ab.lengthRatio < 0.25 &&
    typeof c.avgOutputChars === 'number' &&
    typeof report.baseline?.avgOutputChars === 'number';
  const diagNote =
    lenCollapsed && (ab.pairedDelta ?? 0) < 0
      ? t('verdict.lenCollapse', { cand: c.avgOutputChars, base: report.baseline.avgOutputChars })
      : null;

  const isCompleted = ['completed', 'completed_with_failures'].includes(report.status);
  const isSmoke = report.runType === 'smoke';
  const hasReasoning = Boolean(reasoningInfo?.thinkingCases > 0);
  const currentMaxTokens = reasoningInfo?.currentMaxTokens ?? 2048;
  const suggestedMaxTokens = reasoningInfo?.suggestedMaxTokens ?? 8192;
  const alreadyNoThink = Boolean(reasoningInfo?.alreadyNoThink);
  const canQuickLaunch = Boolean(onQuickLaunch && reasoningInfo?.canQuickLaunch);
  const unavailableTip = canQuickLaunch ? undefined : t('verdict.actionUnavailable');

  const reasoningNote =
    isCompleted && hasReasoning
      ? trunc > 0.02
        ? t('verdict.reasoningTruncNote', { count: reasoningInfo.thinkingCases, maxTokens: currentMaxTokens })
        : isSmoke && !alreadyNoThink
          ? t('verdict.reasoningOkNote', { count: reasoningInfo.thinkingCases, maxTokens: currentMaxTokens })
          : null
      : null;

  const actions = [];
  if (onQuickLaunch && isCompleted) {
    if (trunc > 0.02) {
      actions.push(
        h(
          Button,
          {
            key: 'rerun-tokens',
            variant: 'primary',
            size: 'sm',
            icon: 'play',
            disabled: busy || !canQuickLaunch,
            title: unavailableTip,
            onClick: () => onQuickLaunch(report, { mode: 'full', maxTokensOverride: suggestedMaxTokens }),
          },
          t('verdict.btnRerunTokens', { tokens: suggestedMaxTokens }),
        ),
      );
      if (!alreadyNoThink) {
        actions.push(
          h(
            Button,
            {
              key: 'rerun-nothink',
              size: 'sm',
              icon: 'sliders-horizontal',
              disabled: busy || !canQuickLaunch,
              title: unavailableTip,
              onClick: () => onQuickLaunch(report, { mode: isSmoke ? 'smoke' : 'full', addNoThink: true }),
            },
            isSmoke ? t('verdict.btnRetrySmokeNoThink') : t('verdict.btnRerunFullNoThink'),
          ),
        );
      }
    } else if (isSmoke) {
      actions.push(
        h(
          Button,
          {
            key: 'promote-full',
            variant: 'primary',
            size: 'sm',
            icon: 'play',
            disabled: busy || !canQuickLaunch,
            title: unavailableTip,
            onClick: () => onQuickLaunch(report, { mode: 'full' }),
          },
          t('verdict.btnRunFullFromSmoke'),
        ),
      );
      if (hasReasoning && !alreadyNoThink) {
        actions.push(
          h(
            Button,
            {
              key: 'smoke-nothink',
              size: 'sm',
              icon: 'sliders-horizontal',
              disabled: busy || !canQuickLaunch,
              title: unavailableTip,
              onClick: () => onQuickLaunch(report, { mode: 'smoke', addNoThink: true }),
            },
            t('verdict.btnRetrySmokeNoThink'),
          ),
        );
      }
    }
  }

  return h(
    'div',
    { className: `ev-human-verdict ${tone}` },
    h(
      'div',
      { className:'ev-callout-inner' },h(Icon,{name:tone==='danger'||tone==='warn'?'triangle-alert':tone==='ok'?'circle-check':'info',size:18}),
      h(
        'div',
        { style: { flex: '1 1 360px', minWidth: 0 } },
        h('div', { className: 'ev-human-verdict-title' }, headline),
        h('div', { className: 'ev-human-verdict-sub' }, advice),
      ),
      gateRes && onToggleGates
        ? h(
            Button,
            {
              variant: 'plain',
              'aria-expanded': showGates,
              className: `ev-gate-trigger ${gateRes.verdict === 'PASS' ? 'pass' : 'block'}`,
              onClick: onToggleGates,
              title: t('verdict.gateTitle'),
            },
            h('span', { className: `ev-dot-sm ${gateRes.verdict === 'PASS' ? 'ok' : 'danger'}` }),
            gateRes.verdict === 'PASS'
              ? t('verdict.gatePass', { passed: gateRes.passedCount, total: gateRes.totalCount })
              : t('verdict.gateBlock', { passed: gateRes.passedCount, total: gateRes.totalCount }),
            h(Icon,{name:showGates?'chevron-up':'chevron-down',size:14}),
          )
        : null,
    ),
    reasoningNote ? h('div', { className: 'ev-human-verdict-diag' }, reasoningNote) : null,
    diagNote ? h('div', { className: 'ev-human-verdict-diag' }, diagNote) : null,
    actions.length > 0 ? h('div', { className: 'ev-verdict-actions' }, ...actions) : null,
  );
}

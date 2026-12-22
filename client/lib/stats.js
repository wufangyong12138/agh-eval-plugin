import { translate } from './i18n.js';

export function fmtPct(v, digits = 2) {
  if (v === null || v === undefined || Number.isNaN(v)) return 'N/A';
  return `${(v * 100).toFixed(digits)}%`;
}

export function fmtMs(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return v >= 1000 ? `${(v / 1000).toFixed(2)}s` : `${Math.round(v)}ms`;
}

export function fmtUsd(microUsd) {
  if (!microUsd) return '$0.0000';
  return `$${(microUsd / 1_000_000).toFixed(4)}`;
}

export function fmtTime(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return iso;
  }
}

export function statusBadgeClass(status) {
  if (status === 'completed' || status === 'pass' || status === 'ready' || status === 'L2_PLATFORM_VERIFIED' || status === 'improved' || status === 'approved') return 'pass';
  if (status === 'failed' || status === 'fail' || status === 'unavailable' || status === 'model_wrong' || status === 'regressed') return 'fail';
  if (status === 'completed_with_failures' || status === 'degraded' || status === 'paused_unknown' || status === 'error' || status === 'request_failed' || status === 'grader_error' || status === 'evidence_missing' || status === 'pending_deployment' || status === 'needs_recheck' || status === 'continue_training') return 'error';
  if (status === 'running' || status === 'queued' || status === 'L1_CLIENT_OBSERVED') return 'info';
  return 'neutral';
}

export const FILTER_LABELS = {
  all: '全部',
  failed: '失败',
  regression: 'A/B 退化',
  improved: 'A/B 提升',
  flaky: '波动题',
  model_wrong: '模型答错',
  request_failed: '请求失败',
  grader_error: '评分异常',
  evidence_missing: '证据缺失',
};

export function getFilterLabels(locale = 'zh-CN') {
  return {
    all: translate(locale, 'filter.all'),
    failed: translate(locale, 'filter.failed'),
    regression: translate(locale, 'filter.regression'),
    improved: translate(locale, 'filter.improved'),
    flaky: translate(locale, 'filter.flaky'),
    model_wrong: translate(locale, 'filter.model_wrong'),
    request_failed: translate(locale, 'filter.request_failed'),
    grader_error: translate(locale, 'filter.grader_error'),
    evidence_missing: translate(locale, 'filter.evidence_missing'),
  };
}

/** Exact two-sided McNemar / Sign Test p-value for paired A/B discordant counts (wins, losses). */
export function exactSignTestPValue(wins, losses) {
  const n = wins + losses;
  if (n <= 0) return 1;
  const k = Math.min(wins, losses);
  let comb = 1;
  let tail = 1;
  for (let i = 1; i <= k; i++) {
    comb = (comb * (n - i + 1)) / i;
    tail += comb;
  }
  return Math.min(1, 2 * tail * Math.pow(0.5, n));
}

/** Wilson Score 95% Confidence Interval (Inspect AI / lm-eval standard for finite benchmarks). */
export function wilson95CI(passed, total) {
  if (!total || total <= 0) return null;
  const p = passed / total;
  const z = 1.96;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return { lo: Math.max(0, center - half), hi: Math.min(1, center + half) };
}

/** Deterministic Automated Release Policy (A/B relative non-inferiority gate by default in A/B mode; fixed accuracy gate in single-model mode). */
export function evaluateReleaseGates(
  report,
  policy = { minAccuracyPct: 80, maxTruncationPct: 2, maxRegressions: 0, abRelativeGate: true },
  locale = 'zh-CN',
) {
  const t = (key, params) => translate(locale, key, params);
  const c = report?.candidate;
  if (!c) return { verdict: 'WARN', passedCount: 0, totalCount: 0, gates: [] };
  const minAcc = (policy.minAccuracyPct ?? 80) / 100;
  const maxTrunc = (policy.maxTruncationPct ?? 2) / 100;
  const maxReg = policy.maxRegressions ?? 0;
  const tr = c.traceVerificationBreakdown ?? { L2_PLATFORM_VERIFIED: 0, L1_CLIENT_OBSERVED: 0, L0_NONE: 0 };
  const trTotal = Math.max(1, tr.L2_PLATFORM_VERIFIED + tr.L1_CLIENT_OBSERVED + tr.L0_NONE);
  const traceCov = (tr.L2_PLATFORM_VERIFIED + tr.L1_CLIENT_OBSERVED) / trTotal;
  const useAbRelative = report.compareMode === 'ab' && report.abComparison && policy.abRelativeGate !== false;
  const accGate = useAbRelative
    ? {
        id: 'acc',
        label: t('gate.accAb'),
        ok: (report.abComparison.pairedDelta ?? -1) >= 0,
        detail:
          report.abComparison.pairedDelta !== null
            ? `${report.abComparison.pairedDelta >= 0 ? '+' : ''}${fmtPct(report.abComparison.pairedDelta, 1)}`
            : 'N/A',
      }
    : {
        id: 'acc',
        label: t('gate.accSingle', { pct: policy.minAccuracyPct ?? 80 }),
        ok: c.overallScore >= minAcc,
        detail: fmtPct(c.overallScore, 1),
      };
  const gates = [
    accGate,
    { id: 'comp', label: t('gate.comp'), ok: c.completionRate >= 0.98 && c.infraFailureRate <= 0.02, detail: fmtPct(c.completionRate, 1) },
    { id: 'trunc', label: t('gate.trunc', { pct: policy.maxTruncationPct ?? 2 }), ok: c.truncationRate <= maxTrunc, detail: fmtPct(c.truncationRate, 1) },
    { id: 'trace', label: t('gate.trace'), ok: traceCov >= 0.95, detail: fmtPct(traceCov, 0) },
  ];
  if (report.runType === 'smoke') {
    gates.push({ id: 'sample', label: t('gate.sample'), ok: false, detail: t('gate.sampleDetail', { n: c.totalCases ?? 0 }) });
  }
  if (report.abComparison) {
    const regCount = report.abComparison.regressionCaseIds?.length ?? 0;
    gates.push({ id: 'ab', label: maxReg === 0 ? t('gate.abZero') : t('gate.abMax', { max: maxReg }), ok: regCount <= maxReg, detail: t('gate.abDetail', { n: regCount }) });
  }
  const passedCount = gates.filter((g) => g.ok).length;
  return { verdict: passedCount === gates.length ? 'PASS' : 'BLOCK', passedCount, totalCount: gates.length, gates };
}

/** Lightweight line-level LCS diff for A/B output comparison (zero external deps). */
export function computeLineDiff(baseText, candText) {
  const a = String(baseText ?? '').split(/\r?\n/);
  const b = String(candText ?? '').split(/\r?\n/);
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'ctx', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'del', text: a[i] });
      i++;
    } else {
      out.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ type: 'del', text: a[i++] });
  while (j < n) out.push({ type: 'add', text: b[j++] });
  return out;
}

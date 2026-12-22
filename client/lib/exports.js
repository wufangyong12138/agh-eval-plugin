import { fmtMs, fmtPct, fmtUsd } from './stats.js';
import { translate } from './i18n.js';
import { parseModelOutput } from './thinkingParser.js';

export function downloadFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function buildMarkdownReport(report, cases) {
  const c = report.candidate;
  const lines = [
    `# AGH Model Eval Report — ${report.runId}`,
    '',
    `- **Benchmark**: \`${report.benchmarkId}\` (\`${report.benchmarkVersionId}\`)`,
    `- **Mode**: \`${report.runType}\` / \`${report.compareMode}\` | **Status**: \`${report.status}\``,
    `- **Candidate**: \`${c.displayName}\` (\`${c.targetId}\`)`,
    `- **Primary Score (/total)**: **${fmtPct(c.overallScore)}** (${c.passedCases}/${c.totalCases})`,
    `- **Secondary Score (/graded)**: **${fmtPct(c.validGradedScore)}** (${c.gradedCases}/${c.totalCases})`,
    `- **Completion / Truncation**: ${fmtPct(c.completionRate, 1)} / ${fmtPct(c.truncationRate, 1)}`,
    `- **Latency P50 / P95**: ${fmtMs(c.latencyMs?.p50)} / ${fmtMs(c.latencyMs?.p95)} | **Est. Cost**: ${fmtUsd(c.totalCostMicroUsd)}`,
    `- **Trace (L2/L1/L0)**: ${c.traceVerificationBreakdown?.L2_PLATFORM_VERIFIED ?? 0} / ${c.traceVerificationBreakdown?.L1_CLIENT_OBSERVED ?? 0} / ${c.traceVerificationBreakdown?.L0_NONE ?? 0}`,
    '',
  ];
  if (report.abComparison) {
    const ab = report.abComparison;
    lines.push(
      '## A/B Comparison',
      `- Paired Cases: ${ab.pairedCommonCases} (Coverage ${fmtPct(ab.pairedCoverageRatio, 1)})`,
      `- Paired Delta: **${ab.pairedDelta !== null ? `${ab.pairedDelta >= 0 ? '+' : ''}${fmtPct(ab.pairedDelta)}` : 'N/A'}** (Win ${ab.wins} / Tie ${ab.ties} / Loss ${ab.losses})`,
      `- Regressions: ${ab.regressionCaseIds.join(', ') || 'None'}`,
      `- Improvements: ${ab.improvementCaseIds.join(', ') || 'None'}`,
      '',
    );
  }
  if (cases?.length) {
    lines.push('## Case Samples', '| Case ID | Verdict | Category | Score | Reason |', '| --- | --- | --- | --- | --- |');
    for (const item of cases) {
      lines.push(`| ${item.caseId} | ${item.verdict} | ${item.failureCategory ?? '—'} | ${item.score} | ${String(item.reason ?? '').replace(/\|/g, '/')} |`);
    }
  }
  return lines.join('\n');
}

export function buildSftJsonlFromCases(cases, onlyFailed = true) {
  const seen = new Set();
  const list = (cases ?? []).filter((it) => {
    if (onlyFailed && it.verdict === 'pass') return false;
    if (!it.promptPreview || it.expectedReference === null || it.expectedReference === undefined) return false;
    if (it.failureCategory === 'request_failed' || it.failureCategory === 'grader_error') return false;
    const key = String(it.promptPreview).trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return list
    .map((it) =>
      JSON.stringify({
        messages: [
          { role: 'user', content: it.promptPreview },
          {
            role: 'assistant',
            content: typeof it.expectedReference === 'string' ? it.expectedReference : JSON.stringify(it.expectedReference ?? ''),
          },
        ],
        meta: { caseId: it.caseId, failureCategory: it.failureCategory ?? 'model_wrong' },
      }),
    )
    .join('\n');
}

/** Escape CSV cell and neutralize Spreadsheet Formula Injection (CWE-1236) on untrusted string outputs. */
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsvReport(report, cases) {
  const isAb = report.compareMode === 'ab';
  const header = isAb
    ? ['caseId', 'tags', 'verdict', 'score', 'baselineVerdict', 'baselineScore', 'abStatus', 'latencyMs', 'failureCategory', 'reason', 'responsePreview', 'baselineResponsePreview']
    : ['caseId', 'tags', 'verdict', 'score', 'latencyMs', 'failureCategory', 'reason', 'responsePreview'];
  const rows = [header.join(',')];
  for (const it of cases ?? []) {
    const baseCols = isAb
      ? [it.caseId, (it.tags ?? []).join('|'), it.verdict, it.score, it.baselineVerdict ?? '', it.baselineScore ?? '', it.abStatus ?? '', it.latencyMs ?? '', it.failureCategory ?? '', it.reason ?? '', it.responsePreview ?? '', it.baselineResponsePreview ?? '']
      : [it.caseId, (it.tags ?? []).join('|'), it.verdict, it.score, it.latencyMs ?? '', it.failureCategory ?? '', it.reason ?? '', it.responsePreview ?? ''];
    rows.push(baseCols.map(csvCell).join(','));
  }
  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildHtmlReport(report, cases, gateRes, locale = 'zh-CN') {
  const t = (key, params) => translate(locale, key, params);
  const c = report.candidate ?? {};
  const ab = report.abComparison;
  const isAb = report.compareMode === 'ab' && Boolean(ab);
  const gateBadge = gateRes
    ? `<span class="badge ${gateRes.verdict === 'PASS' ? 'pass' : 'fail'}">${escapeHtml(t('html.gateLabel', { verdict: gateRes.verdict === 'PASS' ? t('html.gatePass') : t('html.gateFail'), passed: gateRes.passedCount, total: gateRes.totalCount }))}</span>`
    : '';
  const abHtml = ab
    ? `<section class="card">
        <h2>${escapeHtml(t('html.abTitle'))}</h2>
        <div class="kpi-grid">
          <div class="kpi"><div class="label">${escapeHtml(t('html.abDelta'))}</div><div class="val">${ab.pairedDelta !== null ? `${ab.pairedDelta >= 0 ? '+' : ''}${fmtPct(ab.pairedDelta)}` : 'N/A'}</div></div>
          <div class="kpi"><div class="label">${escapeHtml(t('html.abWtl'))}</div><div class="val">${ab.wins} / ${ab.ties} / ${ab.losses}</div></div>
          <div class="kpi"><div class="label">${escapeHtml(t('html.abCommon'))}</div><div class="val">${ab.pairedCommonCases}</div></div>
          <div class="kpi"><div class="label">${escapeHtml(t('html.abRegressions'))}</div><div class="val">${ab.regressionCaseIds?.length ?? 0}</div></div>
        </div>
      </section>`
    : '';
  const formatHtmlOutputBlock = (label, rawText) => {
    const parsed = parseModelOutput(rawText ?? '');
    if (!parsed.hasThinking) {
      return `<div class="io-label">${escapeHtml(label)}</div><pre class="pre">${escapeHtml(rawText ?? '')}</pre>`;
    }
    const thinkDetails = `<details class="think-details"${parsed.answer ? '' : ' open'}><summary>${escapeHtml(t('modelOutput.thinkingLabel'))} (${parsed.thinking.length})</summary><pre class="pre think-pre">${escapeHtml(parsed.thinking || t('modelOutput.emptyThinking'))}</pre></details>`;
    const answerHtml = parsed.answer
      ? `<pre class="pre">${escapeHtml(parsed.answer)}</pre>`
      : `<div class="muted" style="margin-top:4px">${escapeHtml(parsed.thinkingTruncated ? t('modelOutput.noFinalTruncated') : t('modelOutput.noFinalEmpty'))}</div>`;
    return `<div class="io-label">${escapeHtml(label)}</div>${thinkDetails}${answerHtml}`;
  };
  const rowsHtml = (cases ?? [])
    .map((it) => {
      const abCell = isAb
        ? `<td>${it.abStatus === 'improved' ? `<span class="badge pass">${escapeHtml(t('cases.abImproved'))}</span>` : it.abStatus === 'regressed' ? `<span class="badge fail">${escapeHtml(t('cases.abRegressed'))}</span>` : `<span class="muted">${escapeHtml(t('cases.abTied'))}</span>`}</td>`
        : '';
      const baseHtml = isAb && it.baselineResponsePreview !== undefined
        ? formatHtmlOutputBlock('Baseline Output', it.baselineResponsePreview ?? '')
        : '';
      const verdictText = it.verdict === 'pass' ? t('cases.verdictPass') : it.verdict === 'fail' ? t('cases.verdictFail') : t('cases.verdictError');
      return `<tr>
        <td class="mono">${escapeHtml(it.caseId)}</td>
        <td><span class="badge ${it.verdict === 'pass' ? 'pass' : it.verdict === 'fail' ? 'fail' : 'warn'}">${escapeHtml(verdictText)}</span></td>
        ${abCell}
        <td class="mono">${escapeHtml(it.score)}</td>
        <td class="mono">${escapeHtml(it.latencyMs ?? '—')}ms</td>
        <td>
          <div>${escapeHtml(it.reason ?? '')}</div>
          <details style="margin-top:4px"><summary>${escapeHtml(t('html.viewIo'))}</summary>
            <div class="io-label">Prompt</div>
            <pre class="pre">${escapeHtml(it.promptPreview ?? '')}</pre>
            ${formatHtmlOutputBlock('Candidate Output', it.responsePreview ?? '')}
            ${baseHtml}
          </details>
        </td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(t('html.lang'))}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(t('html.docTitle', { runId: report.runId }))}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 28px; line-height: 1.55; }
  .wrap { max-width: 1080px; margin: 0 auto; }
  .head { background: #fff; border: 1px solid #e2e8f0; padding: 20px 24px; border-radius: 12px; margin-bottom: 16px; }
  .head h1 { margin: 0 0 8px; font-size: 19px; font-weight: 700; color: #0f172a; }
  .meta { font-size: 13px; color: #475569; display: flex; gap: 14px; flex-wrap: wrap; align-items: center; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 20px; margin-bottom: 16px; }
  .card h2 { margin: 0 0 12px; font-size: 15px; font-weight: 600; color: #0f172a; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
  .kpi { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; }
  .kpi .label { font-size: 12px; color: #64748b; }
  .kpi .val { font-size: 20px; font-weight: 700; margin-top: 4px; color: #0f172a; font-variant-numeric: tabular-nums; }
  .badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; }
  .badge.pass { background: #dcfce7; color: #15803d; }
  .badge.fail { background: #fee2e2; color: #b91c1c; }
  .badge.warn { background: #fef3c7; color: #b45309; }
  .muted { color: #94a3b8; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  th { background: #f8fafc; color: #475569; font-weight: 600; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
  .pre { background: #f8fafc; border: 1px solid #e2e8f0; padding: 8px 10px; border-radius: 6px; white-space: pre-wrap; word-break: break-word; font-size: 11.5px; margin: 6px 0 0; }
  .io-label { font-size: 11px; font-weight: 600; color: #475569; margin-top: 8px; }
  .think-details { margin-top: 4px; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 9px; }
  .think-details summary { cursor: pointer; font-size: 11.5px; font-weight: 600; color: #334155; }
  .think-pre { background: #fff; border-color: #cbd5e1; color: #475569; }
  footer { text-align: center; font-size: 12px; color: #94a3b8; margin-top: 20px; }
  @media print { body { background: #fff; padding: 0; } .card, .head { break-inside: avoid; } }
</style>
</head>
<body>
<div class="wrap">
  <header class="head">
    <h1>${escapeHtml(t('html.h1', { benchmarkId: report.benchmarkId }))}</h1>
    <div class="meta">
      <span>${escapeHtml(t('html.metaRunId'))}<b class="mono">${escapeHtml(report.runId)}</b></span>
      <span>${escapeHtml(t('html.metaCandidate'))}<b>${escapeHtml(c.displayName ?? c.targetId)}</b></span>
      ${report.baseline ? `<span>${escapeHtml(t('html.metaBaseline'))}<b>${escapeHtml(report.baseline.displayName ?? report.baseline.targetId)}</b></span>` : ''}
      <span>${escapeHtml(t('html.metaMode'))}<b>${escapeHtml(report.compareMode === 'ab' ? t('report.compareAb') : t('report.compareSingle'))} (${escapeHtml(report.runType)})</b></span>
      ${gateBadge}
    </div>
  </header>
  <section class="card">
    <h2>${escapeHtml(t('html.coreMetrics'))}</h2>
    <div class="kpi-grid">
      <div class="kpi"><div class="label">${escapeHtml(t('html.kpiOverall'))}</div><div class="val">${escapeHtml(fmtPct(c.overallScore, 1))} (${c.passedCases ?? 0}/${c.totalCases ?? 0})</div></div>
      <div class="kpi"><div class="label">${escapeHtml(t('html.kpiLatency'))}</div><div class="val">${escapeHtml(fmtMs(c.latencyMs?.p50))} / ${escapeHtml(fmtMs(c.latencyMs?.p95))}</div></div>
      <div class="kpi"><div class="label">${escapeHtml(t('html.kpiCompTrunc'))}</div><div class="val">${escapeHtml(fmtPct(c.completionRate, 1))} / ${escapeHtml(fmtPct(c.truncationRate, 1))}</div></div>
      <div class="kpi"><div class="label">${escapeHtml(t('html.kpiCost'))}</div><div class="val">${escapeHtml(fmtUsd(c.totalCostMicroUsd))}</div></div>
    </div>
  </section>
  ${abHtml}
  <section class="card">
    <h2>${escapeHtml(t('html.casesTitle', { n: (cases ?? []).length }))}</h2>
    <table>
      <thead><tr><th>${escapeHtml(t('html.colCaseId'))}</th><th>${escapeHtml(t('html.colVerdict'))}</th>${isAb ? `<th>${escapeHtml(t('html.colAb'))}</th>` : ''}<th>${escapeHtml(t('html.colScore'))}</th><th>${escapeHtml(t('html.colLatency'))}</th><th>${escapeHtml(t('html.colReasonOutput'))}</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </section>
  <footer>${escapeHtml(t('html.footer'))}</footer>
</div>
</body>
</html>`;
}

export const STARTER_BENCHMARK_TEMPLATE = `// benchmark.json
{
  "schemaVersion": "1.0",
  "benchmarkId": "my-custom-eval-v1",
  "name": "自定义多维度评测集 (支持 Agent / RAG / 安全 / 组合评分)",
  "evalMode": "api_single_turn",
  "defaultExtractor": { "type": "after_marker", "marker": "ANSWER:", "fallback": "trim_full_text" },
  "defaultGrader": { "type": "exact_match", "caseSensitive": false, "normalizeWhitespace": true },
  "casesFile": "cases.jsonl"
}

// cases.jsonl (每行一题，可按题覆盖 grader)
{"caseId":"c01","input":{"prompt":"请将工单归类并按 ANSWER:<类别> 输出：用户反馈支付超时扣款失败"},"reference":{"expected":"PAYMENT"},"tags":["payment","p0"]}
{"caseId":"c02","input":{"prompt":"查询上海天气"},"reference":{"expected":{"name":"get_weather","arguments":{"city":"Shanghai"}}},"grader":{"type":"tool_call_match"},"tags":["agent","tool"]}`;

export const STARTER_BENCHMARK_TEMPLATE_EN = `// benchmark.json
{
  "schemaVersion": "1.0",
  "benchmarkId": "my-custom-eval-v1",
  "name": "Custom Multi-Dimensional Eval (supports Agent / RAG / Safety / Composite)",
  "evalMode": "api_single_turn",
  "defaultExtractor": { "type": "after_marker", "marker": "ANSWER:", "fallback": "trim_full_text" },
  "defaultGrader": { "type": "exact_match", "caseSensitive": false, "normalizeWhitespace": true },
  "casesFile": "cases.jsonl"
}

// cases.jsonl (one case per line; per-case grader overrides supported)
{"caseId":"c01","input":{"prompt":"Classify this ticket and output ANSWER:<CATEGORY>: User reports checkout payment timeout"},"reference":{"expected":"PAYMENT"},"tags":["payment","p0"]}
{"caseId":"c02","input":{"prompt":"Check the weather in Shanghai"},"reference":{"expected":{"name":"get_weather","arguments":{"city":"Shanghai"}}},"grader":{"type":"tool_call_match"},"tags":["agent","tool"]}`;

export function getStarterBenchmarkTemplate(locale = 'zh-CN') {
  return locale === 'en' ? STARTER_BENCHMARK_TEMPLATE_EN : STARTER_BENCHMARK_TEMPLATE;
}

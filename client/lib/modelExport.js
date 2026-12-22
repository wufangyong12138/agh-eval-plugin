// Only public labels, IDs and aggregate measurements belong in a comparison export.
function label(value) {
  const text = String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  return /:\/\/|\b(?:api[_ -]?key|authorization|password|secret|token)\s*[:=]|\bbearer\s|(?:^|[^a-z0-9])(?:sk[-_]|ghp_|AIza|gsk_|vault:)[^\s]+/i.test(text)
    ? '[redacted]' : text;
}
const esc = text => label(text).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const valid = Number.isFinite;
function csvField(value) {
  if (valid(value)) return String(value);
  const s = label(value);
  const prefix = /^[\s\u200b-\u200f\u202a-\u202e\u2060-\u206f]*[=+@\-]/.test(s.normalize('NFKC')) ? "'" : '';
  return '"' + prefix + s.replace(/"/g, '""') + '"';
}

export function comparisonCSV({ models, suites, isEn, demo, smoke }) {
  const rows = [isEn
    ? ['Source','Evaluation','Model','Target ID','Scope','Benchmark','Snapshot','Run ID','Role','Cases','Passed','Score (0–1)','P50 (ms)','P95 (ms)','USD per 1000 cases']
    : ['数据来源','评测类型','模型','目标 ID','范围','题集','快照','运行 ID','角色','用例数','通过数','分数 (0–1)','P50 (毫秒)','P95 (毫秒)','每千用例成本 (美元)']];
  const source = demo ? (isEn ? 'Synthetic demo' : '模拟数据') : 'AGH';
  const mode = smoke ? (isEn ? 'Smoke check' : '快速评测') : (isEn ? 'Full' : '全量评测');
  for (const model of models) {
    const head = [source, mode, model.name, model.id];
    const metrics = m => [m.score, m.latency, m.p95, m.cost].map(v => valid(v) ? v : '');
    rows.push([...head, isEn ? 'Macro average' : '宏平均', '', '', '', '', model.n, '', ...metrics(model)]);
    model.cells.forEach((cell, i) => {
      const role = !isEn && cell.role ? ({ baseline: '基线', candidate: '候选' }[cell.role] ?? cell.role) : cell.role;
      rows.push([...head, isEn ? 'Benchmark' : '分项', suites[i].name, suites[i].version, cell.runId, role,
        cell.n, cell.passed, ...metrics(cell)]);
    });
  }
  return '\ufeff' + rows.map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

const style = `
*{box-sizing:border-box}
:root{--paper:white;--ink:#122153;--body:#242e44;--sub:#56647b;--brand:#3248af;--bar:#345ff5;--line:#dfe4ee;--soft:#edf2ff}
body{margin:0;background:var(--paper);color:var(--body);font:14px/1.48 -apple-system,system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{margin:auto;max-width:1180px;padding:40px 4%}
header,.row{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{border-bottom:1px solid var(--line);padding-bottom:15px;color:var(--brand);font-weight:650}
header div{display:flex;align-items:center;gap:12px}
header strong{font-size:12px;padding:5px 10px;background:var(--soft);border-radius:6px}
svg{background:var(--brand);color:var(--paper);border-radius:8px;flex:none}
h1,h2,h3{margin:0;color:var(--ink);letter-spacing:-.025em;line-height:1.25}
h1{margin-top:24px;font-size:30px}h2{font-size:19px;margin:26px 0 10px}h3{font-size:16px}
p,small,footer{margin:6px 0;color:var(--sub)}small,footer{font-size:12px}
section{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:20px}
article{border:1px solid var(--line);border-radius:12px;padding:18px}
ol{margin:14px 0 0;padding:0;list-style:none}li+li{margin-top:13px}
.row{font-size:13px}.row b{white-space:nowrap}
.track{background:var(--soft);margin-top:5px;border-radius:4px}
i{display:block;height:7px;border-radius:4px;background:var(--bar)}
li:first-child i{background:var(--brand)}
.table{overflow:auto}
table{border-collapse:collapse;width:100%;font-size:13px}
th,td{text-align:right;padding:10px 8px;border-bottom:1px solid var(--line)}
th{font-weight:550}th:first-child{text-align:left}
thead th{color:var(--sub);background:var(--soft);font-size:12px}
td b{color:var(--brand)}
footer{margin-top:24px;border-top:1px solid var(--line);padding-top:12px}
footer b{color:var(--body)}
code{font-size:.94em}
@media screen and (prefers-color-scheme:dark){:root{--paper:#191a19;--ink:#e4ebff;--body:#f2f3ee;--sub:#bec7d8;--brand:#a1b6ff;--bar:#7998ff;--line:#383c43;--soft:#273352}}
@media screen and (max-width:800px){main{padding:22px 16px}section{grid-template-columns:1fr}table{min-width:570px}}
@page{margin:13mm}
@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}main{padding:0}h1{font-size:24px}h2{font-size:16px;margin:18px 0 9px}article{padding:12px}section{gap:8px}h3{font-size:14px}li+li{margin-top:9px}.row,table,thead th,footer,small{font-size:11px}.table{overflow:visible}th,td{padding:6px}li,tr,footer{break-inside:avoid}h1,h2,h3,thead{break-after:avoid}}
`;

export function comparisonHTML({ models, suites, isEn, demo, smoke }) {
  const w = (en, zh) => isEn ? en : zh;
  const title = w('Model comparison', '模型对比');
  const summary = w(
    `${models.length} model${models.length === 1 ? '' : 's'} · ${suites.length} shared benchmark${suites.length === 1 ? '' : 's'}`,
    `${models.length} 个模型 · ${suites.length} 个共有题集`
  );
  const pct = v => valid(v) ? (100 * v).toFixed(1) + '%' : '—';
  const time = v => valid(v) ? (v >= 1000 ? (v / 1000).toFixed(2) + ' s' : Math.round(v) + ' ms') : '—';
  const usd = v => !valid(v) ? '—' : v > 0 && v < .001 ? '&lt;$0.001' : '$' + v.toFixed(v < 1 ? 3 : 2);
  function chart(key, heading, unit, format) {
    const high = key === 'score';
    const ordered = models.slice().sort((a,b) => {
      if (!valid(a[key]) || !valid(b[key])) return Number(valid(b[key])) - Number(valid(a[key]));
      return high ? b[key] - a[key] : a[key] - b[key];
    });
    const max = high ? 1 : Math.max(0, ...ordered.map(m => valid(m[key]) ? m[key] : 0));
    return `<article><h3>${heading}</h3><small>${unit} · ${high ? w('Higher is better','越高越好') : w('Lower is better','越低越好')}</small><ol>` +
      ordered.map(m => {
        const v = m[key];
        const width = !max || !valid(v) ? 0 : Math.min(100, Math.max(0, v/max*100));
        return `<li><div class="row"><span>${esc(m.name)}</span><b>${format(v)}</b></div><div class="track" aria-hidden="true"><i style="width:${width.toFixed(2)}%"></i></div></li>`;
      }).join('') + '</ol></article>';
  }
  // Paginate wide matrices by column group so all scores remain visible in print.
  let tables = '';
  for (let i=0; i<suites.length; i+=4) {
    const group = suites.slice(i,i+4);
    tables += `<div class="table"><table><thead><tr><th scope="col">${w('Model','模型')}</th>` +
      group.map(s => `<th scope="col">${esc(s.name)}</th>`).join('') +
      `<th scope="col">${w('Mean score','平均分')}</th><th scope="col">P95</th><th scope="col">${w('Total cases','总用例数')}</th></tr></thead><tbody>` +
      models.map(m => `<tr><th scope="row">${esc(m.name)}</th>` +
        m.cells.slice(i,i+4).map(c => `<td>${pct(c.score)}</td>`).join('') +
        `<td><b>${pct(m.score)}</b></td><td>${time(m.p95)}</td><td>${valid(m.n) ? m.n : '—'}</td></tr>`).join('') +
      '</tbody></table></div>';
  }
  return `<!doctype html><html lang="${w('en','zh-CN')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title} · Eval Agent Workbench</title><style>${style}</style></head>
<body><main><header><div><svg aria-hidden="true" width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7 23v-4m5 4v-8m5 8v-4m5 4V12M7 15l5-5 5 4 6-7"/></svg>Eval Agent Workbench</div>
${demo ? '<strong>'+w('Offline preview · Synthetic data','离线预览 · 模拟数据')+'</strong>' : 'Agnes Harness'}</header>
<h1>${title}</h1><p>${summary} · ${smoke ? w('Smoke checks only','仅快速评测') : w('Full evaluations','全量评测')}</p>
<section>
${chart('score', w('Mean score','平均分'), w('Across benchmarks','跨题集'), pct)}
${chart('latency', w('Latency','延迟'), w('Mean P50','平均 P50'), time)}
${chart('cost', w('Estimated cost','估算成本'), w('USD per 1,000 cases','美元 / 千用例'), usd)}
</section><h2>${w('Benchmark scores','题集分数')}</h2>${tables}
<footer><b>${w('How to read this report','统计说明')}</b>
<p>${w('Each shared benchmark has the same weight. Models are compared on matching snapshots, case sets and trial counts. Latency values average the P50 and P95 of each benchmark separately. A dash indicates missing data.',
'各共有题集权重相同。仅对比快照、用例集和试验次数一致的结果。延迟分别取各题集 P50 和 P95 的平均值。破折号表示数据缺失。')}</p>
<p>${suites.map(s => esc(s.name) + ' <code>' + esc(s.version) + '</code>').join('  ·  ')}</p></footer>
</main></body></html>`;
}

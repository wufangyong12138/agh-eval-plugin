import React from 'react';
import { useI18n } from '../../lib/i18n.js';
import { fmtPct } from '../../lib/stats.js';
import { Icon } from '../icons/Icon.js';
import { Input } from '../shared/Input.jsx';

function MixedCases({ ids }) {
  const { isEn } = useI18n();
  const [filter, setFilter] = React.useState('');
  const matches = ids.filter(id => id.toLowerCase().includes(filter.trim().toLowerCase()));
  const search = isEn ? 'Find a case ID' : '查找用例 ID';

  return (
    <details className="ev-mixed-cases">
      <summary>
        <Icon name="repeat" size={15}/>
        {isEn ? 'Cases with mixed results across runs' : '历史评测中结果不一致的用例'}
        <span className="ev-run-count">{ids.length}</span>
        <Icon name="chevron-down" size={15}/>
      </summary>
      <p>{isEn
        ? 'The same model passed and failed each of these cases on different runs. Eval lists up to 100 case IDs.'
        : '以下用例中，同一模型在不同评测中既有通过也有失败。最多显示 100 个用例 ID。'}</p>
      {ids.length > 8 && <Input type="search" aria-label={search} placeholder={search}
        value={filter} onChange={event => setFilter(event.target.value)} />}
      {matches.length
        ? <ul>{matches.map(id => <li key={id}><code>{id}</code></li>)}</ul>
        : <p role="status">{isEn ? 'No matching case IDs.' : '未找到匹配的用例 ID。'}</p>}
    </details>
  );
}

function TraceSummary({ candidate, summaryOnly }) {
  const { isEn } = useI18n();
  const counts = candidate.traceVerificationBreakdown;
  const levels = [
    ['L2_PLATFORM_VERIFIED', isEn ? 'Verified by the platform' : '平台已验证'],
    ['L1_CLIENT_OBSERVED', isEn ? 'Recorded by Eval' : '评测客户端已记录'],
    ['L0_NONE', isEn ? 'Unverified' : '未验证'],
  ];
  const total = levels.reduce((sum, [key]) => sum + (counts?.[key] ?? 0), 0);
  return (
    <section className="ev-run-traces">
      <h4><Icon name="workflow" size={16}/>{isEn ? 'Request traces' : '请求追踪'}</h4>
      {summaryOnly || !total
        ? <p>{isEn ? 'No case-level trace data is available.' : '暂无用例级追踪数据。'}</p>
        : <>
          <p>{isEn ? 'How Eval recorded the latest request for each case.' : '每个用例最后一次请求的记录方式。'}</p>
          <dl>{levels.map(([key, name], index) => (
            <div key={key}>
              <dt><span className="ev-trace-level">L{2 - index}</span>{name}</dt>
              <dd>{counts[key] ?? 0}</dd>
            </div>
          ))}</dl>
        </>}
    </section>
  );
}

export function RunDetails({ report, run, memoryCard }) {
  const { isEn, locale } = useI18n();
  const w = (en, zh) => isEn ? en : zh;
  const c = report.candidate;
  const interval = report.abComparison?.pairedDeltaCi95;
  const limit = (run?.inferenceParams ?? report.inferenceParams)?.maxTokens;
  const trials = c.trialsPerCase ?? run?.trialsPerCase ?? report.trialsPerCase;
  const runnerExec = run?.runnerExecution ?? report.runnerExecution;
  const computeDisplay =
    runnerExec?.runnerKind === 'http'
      ? `HTTP · ${runnerExec.runnerDisplayName || runnerExec.runnerHost || runnerExec.runnerId}`
      : runnerExec?.runnerKind === 'ssh'
        ? `SSH · ${runnerExec.runnerDisplayName || runnerExec.runnerHost || runnerExec.runnerId}`
        : runnerExec?.executionBackend === 'cloud_runner'
          ? w('External runner', '外部运行器')
          : w('Local machine', '本机运行');
  const memory = memoryCard?.benchmarkId && memoryCard.benchmarkId !== report.benchmarkId ? null : memoryCard;
  const facts = [
    [w('Benchmark snapshot', '题集快照'), <code>{report.benchmarkVersionId || '—'}</code>],
    [w('Target ID', '目标 ID'), <code>{c.targetId || '—'}</code>],
    [w('Compute', '运行环境'), computeDisplay],
    Number.isFinite(limit) && [w('Output token limit', '输出令牌上限'), limit.toLocaleString(locale)],
    Number.isFinite(memory?.totalRuns) && [w('Runs on this benchmark', '该题集历史运行次数'), memory.totalRuns.toLocaleString(locale)],
    interval && [w('A/B score gap (95% interval)', 'A/B 分差（95% 置信区间）'),
      w(`${fmtPct(interval.lo, 1)} to ${fmtPct(interval.hi, 1)}`, `${fmtPct(interval.lo, 1)} 至 ${fmtPct(interval.hi, 1)}`)],
    trials > 1 && [w(`Passed at least once in ${trials} trials`, `${trials} 次中至少通过一次`), fmtPct(c.empiricalPassAtK, 1)],
    trials > 1 && [w(`Passed all ${trials} trials`, `${trials} 次全部通过`), fmtPct(c.empiricalPassPowK, 1)],
  ].filter(Boolean);

  return (
    <div className="ev-run-details">
      <div className="ev-run-details-grid">
        <section>
          <h4><Icon name="clipboard-list" size={16}/>{w('Evaluation details', '评测详情')}</h4>
          <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>
        <TraceSummary candidate={c} summaryOnly={report.granularity === 'summary_only'}/>
      </div>
      {memory?.knownFlakyCaseIds?.length > 0 && <MixedCases ids={memory.knownFlakyCaseIds}/>}
    </div>
  );
}

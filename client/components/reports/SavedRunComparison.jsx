import { Button } from '../shared/Button.jsx';
import React from 'react';
import { useI18n } from '../../lib/i18n.js';
import { fmtPct } from '../../lib/stats.js';
import { Icon } from '../icons/Icon.js';
import { ModelLogo } from '../icons/ModelLogo.jsx';
import { Input } from '../shared/Input.jsx';

const finite = Number.isFinite;
const duration = (value, locale) => finite(value) ? `${value.toLocaleString(locale)} ms` : '—';
const score = value => finite(value) ? fmtPct(value, 1) : '—';

function runTime(run, locale) {
  const date = new Date(run?.createdAt);
  if (!finite(date.valueOf())) return '';
  return date.toLocaleString(locale, {
    month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

function RunIdentity({ name, run, subtitle }) {
  return (
    <div className="ev-saved-identity" title={run.runId}>
      <ModelLogo model={{ name, id: run.candidateTargetId }} size={19}/>
      <div><strong>{name}</strong><small>{subtitle}</small></div>
    </div>
  );
}

function RunChoices({ report, peers, targets, onChoose, returnId }) {
  const { isEn, locale } = useI18n();
  const [filter, setFilter] = React.useState('');
  const search = isEn ? 'Find a model, date or run ID' : '搜索模型、日期或运行 ID';
  const rows = peers.map(run => {
    const name = targets.find(target => target.targetId === run.candidateTargetId)?.displayName || run.candidateTargetId || '—';
    const n = run.totalCases;
    const tokens = run.inferenceParams?.maxTokens;
    const subtitle = [
      runTime(run, locale),
      run.runType === 'smoke' ? (isEn ? 'Smoke check' : '快速评测') : run.compareMode === 'ab' && 'A/B',
      finite(n) && (isEn ? `${n} ${n === 1 ? 'case' : 'cases'}` : `${n} 题`),
      finite(tokens) && (isEn ? `${tokens.toLocaleString(locale)} token limit` : `令牌上限 ${tokens.toLocaleString(locale)}`),
      run.benchmarkVersionId && run.benchmarkVersionId !== report.benchmarkVersionId && (isEn ? 'Different snapshot' : '不同快照'),
    ].filter(Boolean).join(' · ');
    return { run, name, subtitle };
  }).filter(({ run, name, subtitle }) => [name, subtitle, run.runId, run.candidateTargetId]
    .join(' ').toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="ev-saved-choices">
      <div className="ev-saved-prompt">
        <div>
          <h4>{isEn ? 'Choose a saved run' : '选择已保存的评测'}</h4>
          <p>{isEn ? `Compare candidate results on ${report.benchmarkId} without running the models again.`
            : `对比 ${report.benchmarkId} 的待测模型结果，无需重新调用模型。`}</p>
        </div>
        {peers.length > 5 && <Input type="search" value={filter} onChange={e => setFilter(e.target.value)}
          placeholder={search} aria-label={search}/>}
      </div>
      <div className="ev-saved-list">
        {rows.map(({ run, name, subtitle }) => (
          <Button variant="plain" key={run.runId} className="ev-saved-choice"
            autoFocus={run.runId === returnId} onClick={() => onChoose(run)}>
            <RunIdentity name={name} run={run} subtitle={subtitle}/>
            <strong>{score(run.overallScore)}</strong>
            <Icon name="chevron-right" size={16}/>
          </Button>
        ))}
        {!rows.length && <p role="status">{isEn ? 'No matching runs.' : '没有匹配的评测。'}</p>}
      </div>
    </div>
  );
}

function metrics({ report, run }) {
  const c = report.candidate;
  return {
    ...c,
    name: c.displayName || c.targetId || run.candidateTargetId || '—',
    median: c.latencyMs?.p50,
    limit: (run.inferenceParams ?? report.inferenceParams)?.maxTokens,
    snapshot: report.benchmarkVersionId ?? run.benchmarkVersionId,
    smoke: report.runType === 'smoke' || run.runType === 'smoke',
    paired: report.compareMode === 'ab',
    summaryOnly: report.granularity === 'summary_only',
    run,
  };
}

function ComparisonSummary({ current, saved }) {
  const { isEn, locale } = useI18n();
  const gap = (current.overallScore - saved.overallScore) * 100;
  const ms = current.median - saved.median;
  const points = Number(Math.abs(gap).toFixed(1));
  const higher = gap > 0;
  const faster = ms < 0;
  const unit = points === 1 ? 'percentage point' : 'percentage points';
  let headline = isEn ? 'Saved scores' : '已保存的得分';
  if (finite(current.overallScore) && finite(saved.overallScore)) {
    if (gap === 0) headline = isEn ? 'Both runs scored the same' : '两次评测得分相同';
    else if (!points) headline = isEn ? 'Scores differ by less than 0.1 percentage point' : '两次评测得分相差不到 0.1 个百分点';
    else headline = isEn
      ? `This run scored ${points} ${unit} ${higher ? 'higher' : 'lower'}`
      : `本次得分${higher ? '高' : '低'} ${points} 个百分点`;
  }
  let speed = isEn ? 'Median response time is unavailable for one or both runs.' : '缺少响应时间数据，无法比较中位数。';
  if (finite(current.median) && finite(saved.median)) {
    if (!ms) speed = isEn ? 'Median response time was the same.' : '响应时间中位数相同。';
    else speed = isEn
      ? `Median response time was ${duration(Math.abs(ms), locale)} ${faster ? 'shorter' : 'longer'} in this run.`
      : `本次响应时间中位数${faster ? '缩短' : '增加'}了 ${duration(Math.abs(ms), locale)}。`;
  }
  return <div><h4>{headline}</h4><p>{speed}</p></div>;
}

export function ComparisonResult({ current, saved, onChange }) {
  const { isEn, locale } = useI18n();
  const w = (en, zh) => isEn ? en : zh;
  const summary = React.useRef(null);
  React.useEffect(() => {
    if (document.activeElement === document.body) summary.current?.focus({ preventScroll: true });
  }, []);
  const a = metrics(current);
  const b = metrics(saved);
  const notes = [];
  if (a.snapshot && b.snapshot && a.snapshot !== b.snapshot) notes.push(w('The benchmark snapshots differ.', '题集快照不同。'));
  if (a.smoke || b.smoke) notes.push(w('Smoke checks use sampled cases.', '快速评测仅使用抽样用例。'));
  else if ((a.run.caseIdsDigest && b.run.caseIdsDigest && a.run.caseIdsDigest !== b.run.caseIdsDigest) ||
      (finite(a.totalCases) && finite(b.totalCases) && a.totalCases !== b.totalCases)) {
    notes.push(w('The case sets differ.', '用例集合不同。'));
  }
  if (finite(a.limit) && finite(b.limit) && a.limit !== b.limit) {
    notes.push(w('The output token limits differ.', '输出令牌上限不同。'));
  }
  if (a.truncationRate > 0.02 || b.truncationRate > 0.02) {
    notes.push(w('Truncated responses may affect the scores.', '回答被截断可能影响得分。'));
  }
  const rows = [
    [w('Score', '得分'), row => <strong>{score(row.overallScore)}</strong>],
    [w('Cases passed', '通过用例'), row => !row.summaryOnly && finite(row.passedCases) && finite(row.totalCases)
      ? `${row.passedCases} / ${row.totalCases}` : '—'],
    [w('Median response time', '响应时间中位数'), row => duration(row.median, locale)],
    [w('Truncated responses', '截断比例'), row => row.summaryOnly ? '—' : score(row.truncationRate)],
    [w('Output token limit', '输出令牌上限'), row => finite(row.limit) ? row.limit.toLocaleString(locale) : '—'],
  ];

  return (
    <div className="ev-saved-result">
      <div className="ev-saved-prompt">
        <div role="status" tabIndex={-1} ref={summary}><ComparisonSummary current={a} saved={b}/></div>
        <Button icon="arrow-down-up" size="sm" onClick={onChange}>
          {w('Change run', '更换评测')}
        </Button>
      </div>
      {notes.length > 0 && <p className="ev-saved-note"><Icon name="triangle-alert" size={15}/>{notes.join(' ')}</p>}
      <table aria-label={w('Candidate results by run', '各次评测的待测模型结果')}>
        <thead><tr>
          <th scope="col">{w('Metric', '指标')}</th>
          {[a, b].map((row, index) => <th scope="col" key={row.run.runId}>
            <span>{index ? w('Saved run', '已保存的评测') : w('This run', '本次评测')}</span>
            <RunIdentity run={row.run} name={row.name} subtitle={[
              runTime(row.run, locale), row.smoke && w('Smoke', '快速评测'), row.paired && 'A/B',
            ].filter(Boolean).join(' · ')}/>
          </th>)}
        </tr></thead>
        <tbody>{rows.map(([key, render]) => (
          <tr key={key}><th scope="row">{key}</th><td>{render(a)}</td><td>{render(b)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function SavedRunComparison({ report, run, peers, targets = [], querySavedReport }) {
  const { isEn } = useI18n();
  const [selection, setSelection] = React.useState(null);
  const previous = React.useRef(null);
  function clear() {
    previous.current = selection.run.runId;
    setSelection(null);
  }

  async function choose(other) {
    // A slow request must not replace a newer selection or reopen a cleared result.
    const pending = { run: other };
    setSelection(pending);
    try {
      const result = await querySavedReport(other.runId);
      if (result?.runId !== other.runId || !result.candidate) throw new Error('Missing saved report');
      setSelection(active => active === pending ? { run: other, report: result } : active);
    } catch {
      setSelection(active => active === pending ? { run: other, error: true } : active);
    }
  }

  if (!peers.length) return <p className="ev-saved-empty">{isEn
    ? 'There are no other saved results for this benchmark in Run history.'
    : '运行历史中暂无该题集的其他评测结果。'}</p>;
  if (!selection) return <RunChoices report={report} peers={peers} targets={targets} onChoose={choose} returnId={previous.current}/>;
  if (!selection.report) return (
    <div className="ev-saved-prompt">
      <span role="status">{selection.error
        ? (isEn ? 'Could not load this result. Choose another run or try again.' : '无法加载此结果，请重试或选择其他评测。')
        : (isEn ? 'Loading saved result…' : '正在加载评测结果…')}</span>
      <Button size="sm" onClick={clear}>{isEn ? 'Back to runs' : '返回列表'}</Button>
    </div>
  );
  return <ComparisonResult current={{ report, run }} saved={selection} onChange={clear}/>;
}

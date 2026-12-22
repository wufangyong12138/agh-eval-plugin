import React from 'react';
import { Button } from '../shared/Button.jsx';
import { Dropdown } from '../shared/Dropdown.jsx';
import { Icon } from '../icons/Icon.js';
import { MiniRun, ProgressPanel } from './ProgressPanel.jsx';
import { RunDialog } from './RunDialog.jsx';
import { ThroughputChart } from './ThroughputChart.jsx';
import { useWords } from './runState.jsx';

const tones = ['ar-cobalt', 'ar-sky', 'ar-violet', 'ar-slate', 'ar-teal', 'ar-amber', 'ar-pink', 'ar-indigo'];

// Preserve each model's color when another evaluation arrives or completes.
export function useRunColors(runs) {
  const prior = React.useRef(new Map());
  const colors = React.useMemo(() => {
    const next = new Map();
    for (const { runId } of runs) {
      if (prior.current.has(runId)) next.set(runId, prior.current.get(runId));
    }
    const available = tones.filter(tone => ![...next.values()].includes(tone));
    for (const { runId } of runs) {
      if (!next.has(runId)) next.set(runId, available.shift() || tones[next.size % tones.length]);
    }
    return next;
  }, [runs]);
  React.useLayoutEffect(() => { prior.current = colors; }, [colors]);
  return colors;
}

export function ActiveRunsPanel({ runs, targets, benchmarks, progress, selectedId, colors,
  expanded, setExpanded, compact, setCompact, onSelect, onCancel }) {
  const w = useWords();
  const listId = React.useId();
  const [modal, setModal] = React.useState(null);
  const [pending, setPending] = React.useState([]);
  const show = (mode, id) => setModal({ mode, id });
  const title = w('Active runs', '正在运行');
  const model = id => targets.find(target => target.targetId === id)?.displayName || id;
  const jobs = runs.map(run => {
    const id = run.runId;
    const benchmark = benchmarks.find(b => b.versionId === run.benchmarkVersionId);
    const suite = (benchmark?.name || run.benchmarkId || run.benchmarkVersionId || '—')
      .replace(/\s*·\s*\d+\s*(?:题|cases?)\s*$/i, '');
    const candidate = model(run.candidateTargetId);
    const name = run.baselineTargetId ? candidate + ' / ' + model(run.baselineTargetId) : candidate;
    const kind = (run.baselineTargetId ? 'A/B · ' : '') + (run.runType === 'smoke'
      ? w('Smoke check', '快速评测') : w('Full evaluation', '全量评测'));
    return { id, run, candidate, name, kind, suite, tone: colors.get(id), pending: pending.includes(id) };
  });
  for (const job of jobs) {
    job.label = jobs.some(other => other.id !== job.id && other.name === job.name)
      ? '#' + job.id.slice(-6) + ' · ' + job.name : job.name;
  }
  const current = jobs.find(item => item.id === modal?.id);
  async function cancel(id) {
    if (pending.includes(id)) return;
    setPending(ids => [...ids, id]);
    try { await onCancel(id); }
    finally { setPending(ids => ids.filter(other => other !== id)); }
  }
  const toggle = () => setExpanded(!expanded);
  return (
    <section className="ev-active-runs" aria-label={title}>
      <div className="ar-head">
        <Button variant="plain" className="ar-heading ev-active-toggle" onClick={toggle}
          aria-expanded={expanded} aria-controls={listId}>
          <h2>{title}</h2><span>{jobs.length}</span>
        </Button>
        <div className="ar-head-tools">
          {expanded && <div className="ar-segment">
            {[[false, 'layout-grid', w('Card view', '卡片视图')], [true, 'list', w('List view', '列表视图')]].map(
              ([list, icon, label]) => <Button key={icon} variant="plain" aria-pressed={compact === list}
                onClick={() => setCompact(list)} title={label} aria-label={label}><Icon name={icon}/></Button>
            )}
          </div>}
          <Button variant="ghost" size="sm" icon={expanded ? 'chevron-up' : 'chevron-down'}
            onClick={toggle} aria-expanded={expanded} aria-controls={listId}
            aria-label={expanded ? w('Collapse active runs', '折叠正在运行的评测') : w('Expand active runs', '展开正在运行的评测')}/>
        </div>
      </div>
      <div id={listId} hidden={!expanded}>
        {expanded && <>
          <div className={'ar-tiles' + (compact ? ' compact' : '') + (jobs.length === 1 ? ' solo' : '')}>
            {jobs.map(item => <ProgressPanel key={item.id} item={item} progress={progress}
              selected={selectedId === item.id} choose={onSelect} show={show} compact={compact}/>)}
          </div>
          <ThroughputChart jobs={jobs} progress={progress} show={show}/>
          <div className="ar-follow">
            <span><Icon name="file-check-2"/>{w('Open report when finished', '完成后打开报告')}</span>
            <Dropdown aria-label={w('Report to open', '要打开的报告')} align="end" value={selectedId || ''}
              options={[...jobs.map(job => ({ value: job.id, label: job.label, detail: job.suite,
                disabled: job.pending || job.run.status === 'cancelling' })),
                { value: '', label: w('None', '不自动打开') }]} onValueChange={onSelect}/>
          </div>
        </>}
      </div>
      {!expanded && <div className="ar-mini">{jobs.map(item => <MiniRun key={item.id}
        item={item} progress={progress} choose={onSelect}/>)}</div>}
      {modal && (current || modal.mode === 'info') && <RunDialog mode={modal.mode} key={modal.mode}
        item={current} progress={progress} selected={selectedId === current?.id} show={show}
        cancel={cancel} close={() => setModal(null)} choose={onSelect}/>}
    </section>
  );
}

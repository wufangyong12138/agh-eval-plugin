import React from 'react';
import { Button } from '../shared/Button.jsx';
import { DropdownMenu } from '../shared/DropdownMenu.jsx';
import { Icon } from '../icons/Icon.js';
import { displayRate } from '../../lib/runMetrics.js';
import { Elapsed, Model, useLiveJob, useWords } from './runState.jsx';

function Actions({ job, show, choose, selected }) {
  const w = useWords();
  return (
    <DropdownMenu align="end" actions iconOnly className="ar-dots" buttonVariant="ghost"
      panelClassName="ar-actions" label={w('Actions for ', '操作 · ') + job.name} trigger={<Icon name="ellipsis"/>}>
      {close => <>
        <Button variant="plain" role="menuitem" onClick={() => { close(); show('details', job.id); }}>
          <Icon name="clipboard-list"/>{w('Run details', '运行详情')}
        </Button>
        <Button variant="plain" role="menuitem" disabled={job.stopping && !selected}
          onClick={() => { close(); choose(selected ? '' : job.id); }}>
          <Icon name={selected ? 'check' : 'file-text'}/>
          {selected ? w('Don’t open automatically', '取消自动打开') : w('Open report when done', '完成后打开报告')}
        </Button>
        <hr/>
        <Button variant="plain" role="menuitem" disabled={job.stopping}
          onClick={() => { close(); show('stop', job.id); }}>
          <Icon name="square"/>{w('Cancel run…', '取消评测…')}
        </Button>
      </>}
    </DropdownMenu>
  );
}

const Meter = React.memo(function Meter({ name, percent, text, compact }) {
  const progress = percent ?? 0;
  return (
    <div className="ar-meter" role="progressbar" aria-label={name}
      aria-valuenow={percent ?? undefined} aria-valuetext={text}>
      {compact ? <div style={{ width: progress + '%' }}/> :
        Array.from({ length: 50 }, (_, i) => (
          <i key={i} style={{ '--fill': Math.min(100, Math.max(0, progress * 50 - i * 100)) + '%' }}/>
        ))}
    </div>
  );
});

export function ProgressPanel({ item, progress, selected, choose, show, compact }) {
  const job = useLiveJob(item, progress);
  const w = useWords();
  const tasks = job.count + ' / ' + job.total + w(' tasks', ' 个任务');
  const suite = job.suite + ' · ' + job.kind;
  const identity = [job.name, suite, job.id].join(' · ');
  return (
    <article className={'ev-active-row ar-tile ' + job.tone + (compact ? ' ar-row' : '') + (selected ? ' watching' : '')}
      data-run-id={job.id} data-selected={selected} aria-label={identity}
      onClick={e => { if (!e.target.closest('button,.ar-tools') && !job.stopping && !selected) choose(job.id); }}>
      <div className="ar-id">
        <span className="ar-mark"><Model job={job} size={29}/></span>
        <div className="ar-identity">
          <Button variant="plain" className="ar-name" title={identity}
            aria-label={w('Run details', '运行详情') + ' · ' + job.name} onClick={() => show('details', job.id)}>
            {job.name}
          </Button>
          <div className="ar-suite" title={suite}>{suite}</div>
        </div>
      </div>
      <div className="ar-tools">
        <span className={'ar-status ' + job.phase} title={job.statusText}><i/>{job.statusText}</span>
        <Actions {...{ job, show, choose, selected }}/>
      </div>
      <div className="ar-prog">
        <div className="ar-progress-caption">
          <b>{job.percent ?? '—'}{job.percent != null && <span>%</span>}</b>
          <span className="ar-counter" title={tasks}>
            <strong>{job.count}</strong><span>/</span>{job.total} {w('tasks', '个任务')}
          </span>
        </div>
        <Meter name={identity} percent={job.percent} text={job.percent == null ? job.statusText : tasks} compact={compact}/>
        {job.unknown > 0 && <small className="ar-unknown">{job.unknown + w(' unknown tasks', ' 个未知任务')}</small>}
      </div>
      <div className="ar-facts">
        <div>
          <span><Icon name="clock"/>{w('Elapsed', '已用时间')}</span>
          <strong title={job.eta ? w('Estimated remaining: ', '预计剩余：') + job.eta : undefined}>
            {job.phase === 'queued' ? '—' : <Elapsed job={job}/>}
            {job.eta && <em>{w('ETA ', '预计 ')}{job.eta}</em>}
          </strong>
        </div>
        <div>
          <span><Icon name="target"/>{w('Live accuracy', '实时准确率')}</span>
          <strong title={job.gradedTasks > 0 ? `${job.passedTasks} / ${job.gradedTasks}` : undefined}>
            {job.liveAccuracy != null ? `${job.liveAccuracy}%` : '—'}
            {job.gradedTasks > 0 && <em>{job.passedTasks} / {job.gradedTasks}</em>}
          </strong>
        </div>
        <div>
          <span><Icon name="gauge"/>{w('Throughput', '吞吐量')}</span>
          <strong>{displayRate(job.pace)}{job.pace != null && <em>{w(' / min', ' / 分')}</em>}</strong>
        </div>
        <div>
          <span><Icon name="layers"/>{w('Concurrency', '并发数')}</span>
          <strong>
            {job.phase === 'queued'
              ? '—'
              : job.inFlight != null && job.parallel !== '—'
                ? <>{job.inFlight}<em> / {job.parallel}</em></>
                : job.parallel}
          </strong>
        </div>
      </div>
    </article>
  );
}

export function MiniRun({ item, progress, choose }) {
  const job = useLiveJob(item, progress);
  return (
    <Button variant="plain" className={job.tone} data-run-id={job.id}
      title={[job.name, job.suite, job.statusText].join(' · ')} onClick={() => choose(job.id)}>
      <Model job={job} size={18}/><span>{job.name}</span>
      <strong>{job.percent == null ? '—' : job.percent + '%'}</strong>
    </Button>
  );
}

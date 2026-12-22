import React from 'react';
import { Button } from '../shared/Button.jsx';
import { Elapsed, Model, useLiveJob, useWords } from './runState.jsx';

function RunSummary({ item, progress, stop, show, close, cancel, choose, selected }) {
  const job = useLiveJob(item, progress);
  const w = useWords();
  const facts = [
    [w('Status', '状态'), job.statusText],
    [w('Tasks finished', '已完成任务'), job.count + ' / ' + job.total],
    [w('Live accuracy', '实时准确率'), job.liveAccuracy != null ? `${job.liveAccuracy}% (${job.passedTasks}/${job.gradedTasks})` : '—'],
    [w('Elapsed', '已用时间'), <Elapsed job={job}/>],
    [w('Estimated remaining', '预计剩余'), job.eta ?? '—'],
    [w('Concurrency', '并发数'), job.inFlight != null && job.parallel !== '—' ? `${job.inFlight} / ${job.parallel}` : job.parallel],
    [w('Run ID', '评测 ID'), job.id],
  ];
  return <>
    <div className="ar-modal-model"><Model job={job}/><strong>{job.name}</strong><span>{job.suite}</span></div>
    {stop ? <>
      <p>{w('Only this run will stop. Other evaluations will continue.', '仅停止此评测，其他评测会继续。')}</p>
      <footer>
        <Button onClick={close}>{w('Keep running', '继续运行')}</Button>
        <Button variant="danger" icon="square" disabled={job.stopping}
          onClick={() => { cancel(job.id); close(); }}>{w('Cancel run', '取消评测')}</Button>
      </footer>
    </> : <>
      <dl>{facts.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      <footer>
        {!job.stopping && <Button variant="ghost" className="ev-targets-remove"
          onClick={() => show('stop', job.id)}>{w('Cancel run…', '取消评测…')}</Button>}
        {!job.stopping && !selected ?
          <Button variant="primary" onClick={() => { choose(job.id); close(); }}>
            {w('Open report when done', '完成后打开报告')}
          </Button> : <Button onClick={close}>{w('Close', '关闭')}</Button>}
      </footer>
    </>}
  </>;
}

export function RunDialog({ mode, close, ...props }) {
  const w = useWords();
  const ref = React.useRef(null);
  const title = React.useId();
  React.useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="ar-modal" onCancel={close} aria-labelledby={title} onKeyDown={event => event.stopPropagation()}
      onClick={e => { if (e.target === ref.current) close(); }}>
      <section>
        <header>
          <h3 id={title}>{mode === 'stop' ? w('Cancel this run?', '取消此评测？') :
            mode === 'info' ? w('About throughput', '关于吞吐量') : w('Run details', '运行详情')}</h3>
          <Button variant="ghost" size="sm" icon="x" aria-label={w('Close', '关闭')} onClick={close}/>
        </header>
        {mode === 'info' ? <>
          <p>{w('Throughput measures tasks finished per minute over the last 60 seconds, or the time observed if shorter. Each model and trial counts separately. A/B runs include both models.',
            '吞吐量表示最近 60 秒内每分钟完成的任务数。观察不足 60 秒时按实际时间折算。每个模型、每次试验单独计数，A/B 评测包含两个模型。')}</p>
          <p>{w('Only updates received on this page are shown. Gaps indicate missing updates. Reloading the page clears the chart.',
            '仅显示本页收到的进度，缺失的更新会留空。刷新页面会清空图表。')}</p>
          <footer><Button onClick={close}>{w('Close', '关闭')}</Button></footer>
        </> : <RunSummary {...props} close={close} stop={mode === 'stop'}/>}
      </section>
    </dialog>
  );
}

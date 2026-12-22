import React from 'react';
import { Button } from '../shared/Button.jsx';
import { Icon } from '../icons/Icon.js';
import { displayRate } from '../../lib/runMetrics.js';
import { useWords } from './runState.jsx';

// One subscription group for the plot. Individual cards subscribe independently.
// Ignore counter-only changes until the corresponding series has a new sample.
function useSeries(jobs, progress) {
  const subscribe = React.useCallback(notify => {
    const stops = jobs.map(job => progress.subscribe(job.id, notify));
    return () => stops.forEach(stop => stop());
  }, [jobs, progress]);
  const revision = React.useSyncExternalStore(subscribe, () => jobs.map(job =>
    progress.read(job.id)?.metrics?.points.at(-1)?.time ?? 0).join('/'));
  return React.useMemo(() => jobs.map(job => ({
    ...job, points: progress.read(job.id)?.metrics?.points ?? [],
  })), [revision, jobs, progress]);
}

const stamp = (time, seconds) => new Date(time).toTimeString().slice(0, seconds ? 8 : 5);
function buildPlot(series, range) {
  const times = [...new Set(series.flatMap(item => item.points.map(p => p.time)))].sort((a,b) => a - b);
  const end = times.at(-1) || 0;
  const start = Math.min(end - 1000, Math.max(times[0] ?? 0, range === 'all' ? 0 : end - Number(range) * 60000));
  const ticks = times.filter(t => t >= start);
  const lines = series.map(item => ({ ...item, points: item.points.filter(p => p.time >= start) }));
  const peak = lines.reduce((max, line) => line.points.reduce((v, p) => Math.max(v, p.rate), max), 0);
  const step = Math.max(1, Math.ceil(peak / 4));
  const left = time => (time - start) / (end - start) * 100;
  const top = rate => 100 - rate * 25 / step;
  const divisions = end - start < 5000 ? 1 : 4;
  const labels = !ticks.length ? [] : Array.from({ length: divisions + 1 }, (_, i) =>
    stamp(start + (end - start) * i / divisions, end - start < 240000));
  for (const line of lines) {
    line.segments = [];
    for (const p of line.points) {
      if (p.gap || !line.segments.length) line.segments.push([]);
      line.segments.at(-1).push(p);
    }
    line.paths = line.segments.map(points => {
      // Midpoint control handles stay inside each observation's value range.
      const x0 = left(points[0].time) * 9.6;
      let d = 'M' + x0 + ' ' + top(points[0].rate) * 2;
      let x = x0;
      for (let i = 1; i < points.length; ++i) {
        const to = left(points[i].time) * 9.6;
        const mid = (x + to) / 2;
        const y = top(points[i].rate) * 2;
        d += ' C' + mid + ' ' + top(points[i - 1].rate) * 2 + ' ' + mid + ' ' + y + ' ' + to + ' ' + y;
        x = to;
      }
      return { d, area: d + ' L' + x + ' 200 H' + x0 + ' Z' };
    });
  }
  return { ticks, labels, step, lines, left, top };
}

function reading(line, when) {
  if (when == null) return line.points.at(-1);
  const segment = line.segments.find(points => when >= points[0].time && when <= points.at(-1).time);
  if (!segment) return null;
  return segment.reduce((prev, p) => Math.abs(p.time - when) < Math.abs(prev.time - when) ? p : prev);
}

export function ThroughputChart({ jobs, progress, show }) {
  const w = useWords();
  const uid = React.useId().replace(/:/g, '');
  const [range, setRange] = React.useState('5');
  const [cursor, inspect] = React.useState(null);
  const series = useSeries(jobs, progress);
  const plot = React.useMemo(() => buildPlot(series, range), [series, range]);
  const { ticks, labels, lines, step, left, top } = plot;
  const index = cursor == null || !ticks.length ? -1 : Math.min(ticks.length - 1, cursor);
  const when = ticks[index];
  const values = lines.map(line => reading(line, when));
  function hover(event) {
    if (!ticks.length) return;
    if (event.target.closest('.ar-tip')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = 100 * (event.clientX - rect.left) / rect.width;
    const nearest = ticks.reduce((i, t, j) => Math.abs(left(t) - x) < Math.abs(left(ticks[i]) - x) ? j : i, 0);
    inspect(nearest);
  }
  function navigate(event) {
    if (event.key === 'Escape') inspect(null);
    if (!ticks.length || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const base = index < 0 ? ticks.length - 1 : index;
    inspect(Math.max(0, Math.min(ticks.length - 1, base + (event.key === 'ArrowLeft' ? -1 : 1))));
  }
  return (
    <section className="ar-chart">
      <div className="ar-chart-top">
        <div>
          <h3>{w('Throughput', '吞吐量')}</h3>
          <Button variant="plain" className="ar-help" aria-label={w('About throughput', '关于吞吐量')}
            onClick={() => show('info')}><Icon name="info"/></Button>
        </div>
        <div className="ar-segment">
          {[['1','1m','1 分'],['5','5m','5 分'],['all','All','全部']].map(([id, en, zh]) =>
            <Button key={id} variant="plain" aria-pressed={range === id}
              onClick={() => { setRange(id); inspect(null); }}>{w(en, zh)}</Button>)}
        </div>
      </div>
      <div className="ar-series">
        {lines.map(j => <span key={j.id} className={j.tone} title={j.label}><i/><b>{j.label}</b></span>)}
        <em>{w('Tasks / min', '任务 / 分钟')}</em>
      </div>
      <div className="ar-plot" tabIndex={0} role="group"
        aria-label={w('Tasks per minute. Use the arrow keys to inspect points.', '每分钟完成的任务数。使用方向键查看数据。')}
        onPointerMove={hover} onPointerLeave={() => inspect(null)} onBlur={() => inspect(null)} onKeyDown={navigate}>
        {[4, 3, 2, 1, 0].map((v, i) => <div className="ar-grid" key={i} style={{ top: i * 25 + '%' }}>
          <span>{displayRate(step * v)}</span>
        </div>)}
        <svg preserveAspectRatio="none" viewBox="0 0 960 200" aria-hidden="true">
          {lines.map((line, i) => {
            const id = 'ar-fade-' + uid + '-' + i;
            return <g key={line.id} className={line.tone}>
              <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="var(--ink)" stopOpacity=".145"/><stop offset="1" stopColor="var(--ink)" stopOpacity=".008"/>
              </linearGradient></defs>
              {line.paths.map(({ d, area }, k) => <g key={k}>
                <path d={area} fill={'url(#' + id + ')'}/>
                <path d={d} stroke="var(--ink)" strokeWidth="2.4" fill="none" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
              </g>)}
            </g>;
          })}
        </svg>
        {labels.map((label, i) => <span className={'ar-x' + (i % 2 === 0 || labels.length === 2 ? ' fixed' : '')}
          key={i} style={{ left: 100 * i / (labels.length - 1) + '%' }}>{label}</span>)}
        {ticks.length === 0 && <span className="ar-wait">{w('Collecting throughput…', '正在收集吞吐量数据…')}</span>}
        {when != null && <i className="ar-rule" style={{ left: left(when) + '%' }}/>}
        {values.map((p, i) => p && <i key={lines[i].id} className={'ar-point ' + lines[i].tone}
          style={{ top: top(p.rate) + '%', left: left(p.time) + '%' }}/>)}
        {when != null && <div className="ar-tip" role="status"
          style={{ left: 'clamp(0px, calc(' + left(when) + '% - 94px), 100% - 188px)' }}>
          <b>{stamp(when, true)}</b>
          {lines.map((j, i) => <div className={j.tone} key={j.id}><i/><span>{j.label}</span>
            <strong>{displayRate(values[i]?.rate)}</strong></div>)}
        </div>}
      </div>
    </section>
  );
}

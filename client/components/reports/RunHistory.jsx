import { Button } from '../shared/Button.jsx';
import { Dropdown } from '../shared/Dropdown.jsx';
import { isActiveRun, percentDone, useRunSnapshot } from '../../hooks/useRunProgress.js';
import { Input } from '../shared/Input.jsx';
import React from 'react';
import { Icon } from '../icons/Icon.js';
import { ModelLogo } from '../icons/ModelLogo.jsx';
import { ScoreTrendSparkline } from './ScoreTrendSparkline.js';
import { lookupLabel, useI18n } from '../../lib/i18n.js';
import { fmtPct, fmtTime } from '../../lib/stats.js';

const COLLAPSED_KEY = 'agh_eval_history_collapsed';
const DOCK_WIDTH = 940;

// Use the space Harness gives Eval, including when its own sidebar changes width.
export function useRunHistory(root, active) {
  const id = React.useId();
  const trigger = React.useRef(null);
  const [docked, setDocked] = React.useState(false);
  const [drawer, setDrawer] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(() => {
    try { return window.localStorage.getItem(COLLAPSED_KEY) === '1'; }
    catch { return false; }
  });

  React.useLayoutEffect(() => {
    const pane = root.current;
    const measure = () => setDocked(pane.clientWidth >= DOCK_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [root]);

  React.useEffect(() => {
    if (!active || docked) setDrawer(false);
  }, [active, docked]);

  const open = active && (docked ? !collapsed : drawer);
  function toggle() {
    if (!docked) {
      setDrawer(!drawer);
      return;
    }
    setCollapsed(!collapsed);
    try { window.localStorage.setItem(COLLAPSED_KEY, collapsed ? '0' : '1'); }
    catch { /* The in-memory preference still works when storage is unavailable. */ }
  }

  return { id, trigger, open, docked, toggle };
}

export function RunHistoryButton({ panel, count, filtered }) {
  const { t } = useI18n();
  return (
    <Button icon={panel.open ? 'panel-right-close' : 'panel-right-open'} ref={panel.trigger} variant="ghost" size="sm" className="ev-history-trigger"
      aria-expanded={panel.open} aria-controls={panel.open ? panel.id : undefined}
      aria-haspopup={panel.docked ? undefined : 'dialog'}
      title={t(panel.open ? 'runs.collapse' : 'runs.expand')} onClick={panel.toggle}>
      {t('runs.historyTitle')}<span className={filtered ? 'filtered' : ''}>{count}</span>
    </Button>
  );
}

function HistoryRow({ run, active, busy, onSelect, progress, tone }) {
  const frame = useRunSnapshot(progress, run.runId);
  const live = isActiveRun(run);
  const percent = percentDone(frame);
  const status = run.status === 'cancelling' ? run.status : frame?.status || run.status;
  const { t } = useI18n();
  const model = run.candidateTargetId || '—';
  const benchmark = run.benchmarkId ?? run.benchmarkVersionId;
  const count = run.totalCases ?? run.caseIds?.length;
  const delta = run.pairedDelta;
  const time = fmtTime(run.createdAt);
  return (
    <Button variant="plain" className={['ev-run-item', active && 'active', live && tone].filter(Boolean).join(' ')}
      data-run-id={run.runId} disabled={busy} aria-current={active ? 'true' : undefined}
      title={[model, benchmark, run.runId, time].filter(Boolean).join(' · ')}
      onClick={() => onSelect(run.runId)}>
      <span className="ev-hr-model">
        <ModelLogo model={{name:model, id:model}} size={16}/>
        <strong>{model}</strong>
        {live
          ? <span className="ev-hr-live">{percent == null ? '—' : percent + '%'}</span>
          : typeof run.overallScore === 'number'
          ? <b>{fmtPct(run.overallScore, 1).replace('.0%', '%')}</b>
          : <span>{lookupLabel(t, 'status', run.status)}</span>}
      </span>
      <span className="ev-hr-benchmark">{benchmark}</span>
      <span className="ev-hr-meta">
        {live && <span>{lookupLabel(t, 'status', status)}</span>}
        {count != null && <span>{t(count === 1 ? 'runs.oneCase' : 'runs.casesSuffix', {n:count})}</span>}
        {run.runType === 'smoke' && <span className="ev-hr-smoke">{t('runs.smoke')}</span>}
        {!live && typeof delta === 'number' && <span>{delta >= 0 ? '+' : ''}{fmtPct(delta, 0)}</span>}
        <time dateTime={run.createdAt}>{time.slice(-5)}</time>
      </span>
      {live && <span className="ev-active-meter" aria-hidden="true">
        <i style={{width: (percent ?? 0) + '%'}}/>
      </span>}
    </Button>
  );
}

export function RunHistory({
  panel, busy, progress, colors, runs, total, activeId, benchmarkIds, benchmark, setBenchmark,
  search, setSearch, trend, onSelect, onNew, onClear,
}) {
  const { t, locale } = useI18n();
  const dialog = React.useRef(null);
  const list = React.useRef(null);
  const date = React.useMemo(() => new Intl.DateTimeFormat(locale, {
    month:'short', day:'numeric', year:'numeric',
  }), [locale]);

  React.useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const host = node.closest('.agh-eval-studio').parentElement;
    const fit = () => {
      const box = host.getBoundingClientRect();
      node.style.top = Math.max(0, box.top) + 'px';
      node.style.right = Math.max(0, innerWidth - box.right) + 'px';
      node.style.height = Math.min(box.height, innerHeight) + 'px';
      node.style.maxWidth = Math.max(0, box.width - 24) + 'px';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    window.addEventListener('resize', fit);
    node.showModal();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
      node.close();
    };
  }, [panel.docked]);

  React.useLayoutEffect(() => {
    const host = list.current;
    if (!host) return;
    const selected = host.querySelector('[aria-current]');
    if (!selected) return;
    const item = selected.getBoundingClientRect();
    const box = host.getBoundingClientRect();
    if (item.top < box.top || item.bottom > box.bottom) {
      host.scrollTop += item.top - box.top - (box.height - item.height) / 2;
    }
  }, [activeId, panel.docked]);

  function dismiss() {
    panel.toggle();
    panel.trigger.current?.focus({preventScroll:true});
  }

  function choose(id) {
    if (!panel.docked) dismiss();
    onSelect(id);
    const host = panel.trigger.current?.closest('.home-page-host');
    if (host) host.scrollTop = 0;
  }

  const content = <>
    <div className="ev-hr-head">
      <h3>{t('runs.historyTitle')}</h3>
      <span aria-live="polite">{onClear ? runs.length + ' / ' + total : total}</span>
      <Button variant="plain" className="ev-hr-collapse" onClick={dismiss}
        title={t('runs.collapse')} aria-label={t('runs.collapse')}>
        <Icon name={panel.docked ? 'panel-right-close' : 'x'} size={17}/>
      </Button>
    </div>
    <div className="ev-hr-filters">
      <label className="ev-hr-search">
        <Icon name="search" size={15}/>
        <Input type="search" value={search}
          placeholder={t('runs.searchPh')} aria-label={t('runs.searchPh')}
          onChange={event => setSearch(event.target.value)}/>
      </label>
      {(benchmarkIds.length > 1 || benchmark !== 'all') && (
        <Dropdown aria-label={t('runs.filterBenchmark')} value={benchmark}
          onValueChange={setBenchmark} options={[
            { value: 'all', label: t('runs.allBenchmarksOpt', { n: total }) },
            ...benchmarkIds.map(id => ({ value: id, label: id })),
          ]}/>
      )}
    </div>
    <div className="ev-run-list-scroll" ref={list} aria-busy={busy}>
      {runs.length === 0 && (
        <div className="ev-hr-empty">
          {t(onClear ? 'runs.noMatch' : 'runs.emptyList')}
          {onClear && <Button size="sm" onClick={onClear}>{t('runs.clearFilter')}</Button>}
        </div>
      )}
      {runs.map((run, i) => {
        const when = new Date(run.createdAt);
        const day = isNaN(when) ? '' : date.format(when);
        const newDay = !i || when.toDateString() !== new Date(runs[i-1].createdAt).toDateString();
        return (
          <React.Fragment key={run.runId}>
            {newDay && day && <h4 className="ev-hr-day">{day}</h4>}
            <HistoryRow progress={progress} tone={colors?.get(run.runId)} run={run} active={activeId === run.runId} busy={busy} onSelect={choose}/>
          </React.Fragment>
        );
      })}
    </div>
    <div className="ev-hr-footer">
      <ScoreTrendSparkline runs={trend.runs} benchmarkLabel={trend.label}/>
      <Button icon="plus" onClick={onNew}>
        {t('runs.btnNew')}
      </Button>
    </div>
  </>;

  const props = { id:panel.id, 'aria-label':t('runs.historyTitle'), className:'ev-history-panel' };
  return panel.docked ? (
    <aside {...props} onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        dismiss();
      }
    }}>{content}</aside>
  ) : (
    <dialog {...props} ref={dialog} onCancel={dismiss} onClick={event => {
      if (event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dismiss();
    }}>{content}</dialog>
  );
}

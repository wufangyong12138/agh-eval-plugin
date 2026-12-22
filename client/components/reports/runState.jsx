import React from 'react';
import { useI18n } from '../../lib/i18n.js';
import { elapsedTime, estimateRemaining } from '../../lib/runMetrics.js';
import { percentDone, useRunSnapshot } from '../../hooks/useRunProgress.js';
import { ModelLogo } from '../icons/ModelLogo.jsx';

const phaseNames = {
  running: ['Running', '运行中'], queued: ['Queued', '排队中'],
  recovering: ['Recovering', '恢复中'], stopping: ['Stopping', '停止中'],
  delayed: ['Updates delayed', '更新延迟'],
};

export function useWords() {
  const { isEn } = useI18n();
  return (en, zh) => isEn ? en : zh;
}

export function useLiveJob(job, progress) {
  const frame = useRunSnapshot(progress, job.id);
  const w = useWords();
  const stopping = job.pending || job.run.status === 'cancelling' || frame?.status === 'cancelling';
  const phase = stopping ? 'stopping' : frame?.delayed ? 'delayed' : frame?.status || job.run.status;
  const phaseEntry = phaseNames[phase] ?? phaseNames.running;
  const percent = percentDone(frame);
  const gradedTasks = Number.isFinite(frame?.gradedTasks) ? frame.gradedTasks : 0;
  const passedTasks = Number.isFinite(frame?.passedTasks) ? frame.passedTasks : 0;
  const liveAccuracy = gradedTasks > 0
    ? Math.round((passedTasks / gradedTasks) * 100)
    : Number.isFinite(frame?.liveAccuracy)
      ? Math.round(frame.liveAccuracy * 100)
      : null;
  const inFlight = Number.isFinite(frame?.inFlightTasks) ? frame.inFlightTasks : null;
  const eta = phase === 'running'
    ? estimateRemaining(frame?.settledTasks, frame?.totalTasks, frame?.metrics?.rate)
    : null;
  return {
    ...job, name: job.label, phase, stopping, percent, statusText: w(...phaseEntry),
    count: percent == null ? '—' : frame.settledTasks ?? 0,
    total: frame?.totalTasks || '—',
    unknown: frame?.unknownTasks ?? 0,
    parallel: frame?.currentConcurrency ?? '—',
    inFlight,
    passedTasks,
    gradedTasks,
    liveAccuracy,
    eta,
    pace: frame?.metrics?.rate,
  };
}

export function Model({ job, size = 28 }) {
  return <ModelLogo model={{ name: job.candidate, id: job.run.candidateTargetId }} size={size}/>;
}

export function Elapsed({ job }) {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return elapsedTime(Date.parse(job.run.startedAt || job.run.createdAt), now);
}

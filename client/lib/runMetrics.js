// Observations live only as long as the progress subscription. A task is one
// role × trial × case. Never infer a rate from the case count or from boot.
const WINDOW = 60_000;
const GAP = 12_000;
const MAX_POINTS = 600;

export function sampleThroughput(previous, frame, now) {
  const count = frame.settledTasks;
  const last = previous?.window.at(-1);
  const points = previous?.points ?? [];
  const active = frame.status === 'running' && !frame.delayed && Number.isFinite(count);
  if (!active) return { window: [], points, rate: null };
  if (!last || count < last.count || now < last.time || now - last.time > GAP) {
    return { window: [{ time: now, count }], points, rate: null };
  }
  // Limit sampling and drawing to once per second even on very fast streams.
  if (now - last.time < 1000) return previous;
  const window = previous.window.filter(p => p.time >= now - WINDOW);
  const first = window[0];
  const rate = (count - first.count) * WINDOW / (now - first.time);
  window.push({ time: now, count });
  // Keep the entire observed span for All, reducing resolution for long jobs.
  // Carry any break forward so compaction never connects a gap.
  const next = points.length < MAX_POINTS ? points.slice() : points.flatMap((p, i) =>
    i % 2 === 0 ? [{ ...p, gap: p.gap || points[i - 1]?.gap }] : []);
  const droppedGap = points.length === MAX_POINTS && points.at(-1).gap;
  next.push({ time: now, rate, gap: previous.rate == null || droppedGap });
  return { window, points: next, rate };
}

export function displayRate(value) {
  if (value == null) return '—';
  return value >= 10000 ? Math.round(value / 1000) + 'k' : String(Math.round(value * 10) / 10);
}

export function elapsedTime(start, now) {
  if (!Number.isFinite(start)) return '—';
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const minutes = Math.floor(seconds / 60);
  const parts = [minutes % 60, seconds % 60];
  if (minutes >= 60) parts.unshift(Math.floor(minutes / 60));
  return parts.map(n => String(n).padStart(2, '0')).join(':');
}

export function estimateRemaining(settled, total, ratePerMin) {
  if (!Number.isFinite(settled) || !Number.isFinite(total) || total <= settled) return null;
  if (!Number.isFinite(ratePerMin) || ratePerMin <= 0) return null;
  const remainingSec = Math.max(1, Math.ceil(((total - settled) / ratePerMin) * 60));
  if (remainingSec < 60) return `~${remainingSec}s`;
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  if (mins < 60) return secs > 0 ? `~${mins}m ${String(secs).padStart(2, '0')}s` : `~${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hrs}h ${String(remMins).padStart(2, '0')}m` : `~${hrs}h`;
}

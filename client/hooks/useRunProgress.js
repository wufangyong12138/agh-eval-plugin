import React from 'react';
import { sampleThroughput } from '../lib/runMetrics.js';

export function isActiveRun(run) {
  return ['queued', 'running', 'recovering', 'cancelling'].includes(run?.status);
}

export function percentDone(frame) {
  return frame?.totalTasks > 0
    ? Math.min(100, Math.floor(100 * (frame.settledTasks ?? 0) / frame.totalTasks))
    : null;
}

// The first snapshot can arrive before onFrame is attached. Read status if
// the stream goes quiet, and switch to polling if this connection drops.
function followRun(profile, runId, publish, finish) {
  const controller = new AbortController();
  const { signal } = controller;
  let stream, offFrame, offDisconnect, timer;
  let connected = false;
  let latest;
  let failures = 0;
  let reading = false;

  function stop() {
    if (signal.aborted) return;
    clearTimeout(timer);
    offFrame?.();
    offDisconnect?.();
    controller.abort();
    stream?.close?.('closed');
  }

  function schedule(delay) {
    if (signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(readStatus, delay);
  }

  function accept(frame, freshRead = false) {
    if (signal.aborted || !frame?.status || (frame.runId && frame.runId !== runId)) return;
    // Sequence numbers restart with the worker. An uncontested status read
    // after disconnect is authoritative even if the new sequence is lower.
    if (!freshRead && frame.seq != null && latest?.seq != null && frame.seq <= latest.seq) return;
    if (!isActiveRun(frame)) {
      stop();
      finish(runId, frame.status);
      return;
    }
    failures = 0;
    latest = frame;
    publish(frame);
    schedule(connected && frame.status !== 'cancelling' ? 5000 : 1500);
  }

  async function readStatus() {
    if (reading || signal.aborted) return;
    reading = true;
    const before = latest;
    try {
      const frame = await profile.services.query('eval.run.status', { runId });
      if (!frame?.status || (frame.runId && frame.runId !== runId)) throw new Error('Missing status');
      if (before === latest) accept(frame, !connected);
    } catch {
      if (!signal.aborted && before === latest && ++failures === 2) {
        publish({ ...latest, runId, delayed: true });
      }
    } finally {
      reading = false;
      if (before === latest) schedule(failures > 1 ? 5000 : 1500);
    }
  }

  async function connect() {
    if (!profile.streams?.open) return readStatus();
    schedule(850);
    try {
      stream = await profile.streams.open('eval.progress', { runId }, { signal });
      if (signal.aborted) return stream.close?.('closed');
      connected = true;
      offDisconnect = stream.onDisconnect?.(() => {
        connected = false;
        schedule(0);
      });
      offFrame = stream.onFrame(frame => accept(frame));
      if (signal.aborted) offFrame?.();
    } catch {
      connected = false;
      schedule(0);
    }
  }

  void connect();
  return stop;
}

// Keep the subscriptions alive across tab changes and collapsed panels.
// Only the two rows displaying a changed run need a fresh snapshot.
function createProgressStore() {
  const snapshots = new Map();
  const listeners = new Map();
  return {
    read: id => snapshots.get(id),
    subscribe(id, listener) {
      if (!listeners.has(id)) listeners.set(id, new Set());
      const group = listeners.get(id);
      group.add(listener);
      return () => {
        group.delete(listener);
        if (!group.size) listeners.delete(id);
      };
    },
    publish(id, frame) {
      if (frame) {
        const metrics = sampleThroughput(snapshots.get(id)?.metrics, frame, Date.now());
        snapshots.set(id, { ...frame, metrics });
      } else snapshots.delete(id);
      listeners.get(id)?.forEach(fn => fn());
    },
  };
}

export function useRunSnapshot(store, id) {
  const subscribe = React.useCallback(fn => store.subscribe(id, fn), [store, id]);
  return React.useSyncExternalStore(subscribe, () => store.read(id));
}

export function useRunProgress(profile, activeRuns, onFinish) {
  const store = React.useMemo(createProgressStore, [profile]);
  const watchers = React.useRef(new Map());
  const finish = React.useRef(onFinish);
  React.useLayoutEffect(() => { finish.current = onFinish; });

  React.useEffect(() => {
    const watching = watchers.current;
    return () => {
      watching.forEach(stop => stop());
      watching.clear();
    };
  }, [store]);

  React.useEffect(() => {
    const ids = new Set(activeRuns.map(run => run.runId));
    for (const [id, stop] of watchers.current) {
      if (ids.has(id)) continue;
      stop();
      watchers.current.delete(id);
      store.publish(id, null);
    }
    for (const id of ids) {
      if (watchers.current.has(id)) continue;
      const stop = followRun(profile, id, frame => store.publish(id, frame),
        (runId, status) => finish.current(runId, status));
      watchers.current.set(id, stop);
    }
  }, [profile, activeRuns, store]);
  return store;
}

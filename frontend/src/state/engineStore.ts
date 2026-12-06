// External store holding the latest engine snapshot + recent event window.
// Using useSyncExternalStore keeps React updates coarse (one per engine message),
// so the 3D scene and charts read the store without per-frame React churn.
import { useSyncExternalStore } from 'react';
import { EngineLink, type LinkStatus } from '../api/socket';
import type { Health, SimEvent, Snapshot } from '../api/types';
import { api, ApiError } from '../api/rest';

const EVENT_WINDOW = 600;

export interface EngineStoreState {
  link: LinkStatus;
  linkDetail?: string;
  snapshot: Snapshot | null;
  health: Health | null;
  events: SimEvent[]; // Oldest -> newest, current epoch only.
  lastError: { code: string; message: string; at: number } | null;
  selectedCoreId: number | null;
  autoStepIntervalMs: number;
  busy: boolean;
}

let state: EngineStoreState = {
  link: 'connecting',
  snapshot: null,
  health: null,
  events: [],
  lastError: null,
  selectedCoreId: null,
  autoStepIntervalMs: 180,
  busy: false,
};

const listeners = new Set<() => void>();
function set(patch: Partial<EngineStoreState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const engineStore = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  selectCore(id: number | null) {
    set({ selectedCoreId: id });
  },
  setAutoStepIntervalMs(ms: number) {
    set({ autoStepIntervalMs: Math.max(40, Math.min(2000, ms)) });
    syncAutoStepLoop();
  },
  reportError(code: string, message: string) {
    set({ lastError: { code, message, at: Date.now() } });
  },
  clearError() {
    set({ lastError: null });
  },
  /** Applies a snapshot returned by a REST mutation (identical to the WS snapshot). */
  applySnapshot(s: Snapshot) {
    acceptSnapshot(s);
  },
  /** Shared helper to run an engine mutation and apply its returned snapshot. */
  async exec(fn: () => Promise<{ state: Snapshot }>): Promise<boolean> {
    set({ busy: true });
    try {
      const res = await fn();
      acceptSnapshot(res.state);
      set({ lastError: null });
      return true;
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, 'CLIENT', String(err));
      engineStore.reportError(e.code, e.message);
      return false;
    } finally {
      set({ busy: false });
    }
  },
};

let autoTimer: ReturnType<typeof setInterval> | null = null;
let stepInFlight = false;
let seqResetPending = false;

function currentRunState(s: Snapshot | null): string {
  return s?.run?.state ?? s?.run?.mode ?? 'stopped';
}

function syncAutoStepLoop() {
  const shouldRun = state.link === 'online' && currentRunState(state.snapshot) === 'running';
  if (!shouldRun) {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    return;
  }
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = setInterval(async () => {
    if (stepInFlight || state.link !== 'online' || !state.snapshot || currentRunState(state.snapshot) !== 'running') return;
    const wls = state.snapshot.workloads;
    if (wls.length > 0 && wls.every((w) => w.state === 'completed')) {
      stepInFlight = true;
      try {
        const res = await api.simulationControl('pause');
        acceptSnapshot(res.state);
      } catch {
        // Ignore transient errors
      } finally {
        stepInFlight = false;
      }
      return;
    }
    stepInFlight = true;
    try {
      const res = await api.step(1);
      acceptSnapshot(res.state);
    } catch {
      // Stop auto-stepping if an error occurs
    } finally {
      stepInFlight = false;
    }
  }, state.autoStepIntervalMs);
}

function acceptSnapshot(s: Snapshot) {
  const prev = state.snapshot;
  // Never regress within an epoch — except immediately after a WebSocket reconnect (server may have restarted).
  if (!seqResetPending && prev && prev.epoch === s.epoch && prev.lastSeq > s.lastSeq) return;
  const rebasedEpoch = prev ? (prev.epoch === s.epoch && prev.lastSeq > s.lastSeq) : false;
  seqResetPending = false;
  const epochChanged = !prev || prev.epoch !== s.epoch || rebasedEpoch;
  const simStateChanged = currentRunState(prev) !== currentRunState(s);
  set({
    snapshot: s,
    events: epochChanged ? [] : state.events,
    selectedCoreId: epochChanged ? null : state.selectedCoreId,
  });
  if (epochChanged || simStateChanged) {
    syncAutoStepLoop();
  }
}

const link = new EngineLink({
  onResetSeqGuard: () => {
    seqResetPending = true;
  },
  onStatus: (linkStatus, linkDetail) => {
    set({ link: linkStatus, linkDetail });
    syncAutoStepLoop();
    if (linkStatus === 'online') api.health().then((health) => set({ health }), () => undefined);
  },
  onSnapshot: acceptSnapshot,
  onEvents: (incoming) => {
    const epoch = state.snapshot?.epoch;
    const merged = state.events.concat(incoming.filter((e) => e.epoch === epoch));
    // Deduplicate by seq (backfill may overlap) and keep a bounded window.
    const seen = new Set<number>();
    const unique = merged.filter((e) => (seen.has(e.seq) ? false : (seen.add(e.seq), true)));
    unique.sort((a, b) => a.seq - b.seq);
    set({ events: unique.slice(-EVENT_WINDOW) });
  },
  onProtocolError: (code, message) => engineStore.reportError(code, message),
});

let started = false;
export function startEngineLink() {
  if (started) return;
  started = true;
  link.start();
}

export function stopEngineLink() {
  started = false;
  link.stop();
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
}

export function resetEngineStoreState() {
  seqResetPending = true;
  set({
    link: 'connecting',
    snapshot: null,
    events: [],
    lastError: null,
    selectedCoreId: null,
    busy: false,
  });
}

export function reconnectEngineLink() {
  stopEngineLink();
  resetEngineStoreState();
  startEngineLink();
}

export function useEngine<T>(selector: (s: EngineStoreState) => T): T {
  return useSyncExternalStore(engineStore.subscribe, () => selector(state));
}

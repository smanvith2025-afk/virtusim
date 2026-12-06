// Resilient WebSocket link to the C++ engine.
// - Exponential-backoff reconnect.
// - Every event carries (epoch, seq). A gap within an epoch triggers a REST backfill;
//   if the gap is outside the retention window, a full snapshot resync is requested.
// - The state shown in the UI is ALWAYS the latest engine snapshot; events feed the
//   event log and drive state-change visuals. Nothing is synthesised client-side.
import { api } from './rest';
import type { ServerMessage, SimEvent, Snapshot } from './types';

export type LinkStatus = 'connecting' | 'online' | 'reconnecting' | 'offline';

export interface LinkHandlers {
  onStatus(status: LinkStatus, detail?: string): void;
  onResetSeqGuard?: () => void;
  onSnapshot(state: Snapshot): void;
  onEvents(events: SimEvent[]): void;
  onProtocolError(code: string, message: string): void;
}

export class EngineLink {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private timer: number | undefined;
  private stopped = false;
  private epoch = -1;
  private lastSeq = 0;
  private backfilling = false;

  constructor(private readonly h: LinkHandlers) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
  }

  resync(): void {
    this.send({ type: 'resync' });
  }

  private send(msg: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private connect(): void {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const wsBase = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_WS_BASE_URL?.trim();
    const url = wsBase ? `${wsBase.replace(/\/$/, '')}/ws` : `${proto}://${location.host}/ws`;
    this.h.onStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.epoch = -1;
      this.lastSeq = 0;
      this.backfilling = false;
      this.h.onResetSeqGuard?.();
      this.h.onStatus('online');
    };
    ws.onmessage = (m) => this.handle(m.data as string);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped) return;
      this.attempt += 1;
      const delay = Math.min(10000, 500 * 2 ** Math.min(this.attempt - 1, 5));
      this.h.onStatus(this.attempt > 6 ? 'offline' : 'reconnecting', `retry in ${Math.round(delay / 100) / 10}s`);
      this.timer = window.setTimeout(() => this.connect(), delay);
    };
  }

  private handle(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      this.h.onProtocolError('BAD_FRAME', 'Engine sent a non-JSON frame');
      return;
    }
    switch (msg.type) {
      case 'hello':
        if (msg.protocol !== 1) this.h.onProtocolError('PROTOCOL_MISMATCH', `Engine protocol v${msg.protocol}, UI expects v1`);
        break;
      case 'snapshot':
        if (msg.state.epoch !== this.epoch) {
          this.epoch = msg.state.epoch;
          this.lastSeq = msg.state.lastSeq;
          // New epoch (reset or first connect): load retained history of this epoch.
          void this.backfill(0);
        } else if (msg.state.lastSeq > this.lastSeq && !this.backfilling) {
          void this.backfill(this.lastSeq);
        }
        this.h.onSnapshot(msg.state);
        break;
      case 'event': {
        const e = msg.event;
        if (e.epoch !== this.epoch) return; // A snapshot for the new epoch follows.
        if (e.seq <= this.lastSeq) return; // Duplicate.
        if (e.seq !== this.lastSeq + 1) {
          void this.backfill(this.lastSeq);
          return;
        }
        this.lastSeq = e.seq;
        this.h.onEvents([e]);
        break;
      }
      case 'error':
        this.h.onProtocolError(msg.error.code, msg.error.message);
        break;
      case 'pong':
        break;
    }
  }

  private async backfill(since: number): Promise<void> {
    if (this.backfilling) return;
    this.backfilling = true;
    try {
      let cursor = since;
      for (;;) {
        const page = await api.events(cursor, 2000);
        if (page.epoch !== this.epoch) break;
        if (page.gap) {
          this.resync();
          break;
        }
        const fresh = page.events.filter((e) => e.seq > this.lastSeq || since === 0);
        if (fresh.length) {
          this.lastSeq = Math.max(this.lastSeq, fresh[fresh.length - 1]!.seq);
          this.h.onEvents(fresh);
        }
        if (page.events.length === 0 || page.events[page.events.length - 1]!.seq >= page.lastSeq) break;
        cursor = page.events[page.events.length - 1]!.seq;
      }
    } catch (err) {
      this.h.onProtocolError('BACKFILL_FAILED', (err as Error).message);
    } finally {
      this.backfilling = false;
    }
  }
}

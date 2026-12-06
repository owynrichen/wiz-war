// A worker_threads pool for AI decisions (wiz-war-x0f.5): the search runs off the server's event loop, the state
// goes over by structured clone, and the same state, player, style and seed give the same action as an inline call.
// If workers can't start (or one crashes or hangs) the decision is made inline instead, so a game never stalls.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { chooseAction, type AIStyle } from '@wizwar/ai';
import type { Action, GameState, PlayerId } from '@wizwar/engine';

export interface AiJob {
  id: number;
  state: GameState;
  playerId: PlayerId;
  style: AIStyle;
  seed: number;
  budgetMs?: number;
}

export interface AiReply {
  id: number;
  action: Action | null;
  ms: number;
  error?: string;
}

export interface AiRequest extends Omit<AiJob, 'id'> {
  /** jobs are dropped (cancelled) by cancel(matchId) */
  matchId: string;
  /** checked again just before a queued job starts; false cancels it (the match moved on or ended) */
  live?: () => boolean;
}

export interface AiResult {
  action: Action | null;
  /** search time in the worker (or inline) */
  ms: number;
  /** where it ran */
  where: 'worker' | 'inline';
  /** the match ended or moved on first; ignore the action */
  cancelled?: boolean;
}

interface Pending {
  id: number;
  req: AiRequest;
  resolve: (r: AiResult) => void;
}

interface Slot {
  worker: Worker;
  ready: boolean;
  job: Pending | null;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface AiPoolOptions {
  /** worker threads; 0 runs every decision inline */
  size: number;
  /** a job running longer than this is abandoned: its worker is replaced and the decision made inline */
  hardTimeoutMs?: number;
  /** worker entry (tests point this at a broken file to exercise the fallback) */
  workerUrl?: URL;
}

/** Default pool size: one thread per spare core, at most 4 (AI_WORKERS overrides it; 0 = inline). */
export function defaultAiWorkers(env: Record<string, string | undefined> = process.env): number {
  if (env.AI_WORKERS !== undefined && env.AI_WORKERS !== '') {
    const n = Math.floor(Number(env.AI_WORKERS));
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 64) : 0;
  }
  return Math.max(1, Math.min(4, availableParallelism() - 1));
}

const MAX_RESPAWNS = 5;

/** tsx's loader, resolved from here so workers start whatever the process's working directory. */
function tsxLoader(): string {
  try {
    return import.meta.resolve('tsx');
  } catch {
    return 'tsx';
  }
}

export class AiPool {
  private slots: Slot[] = [];
  private queue: Pending[] = [];
  private nextId = 1;
  private respawns = 0;
  private closed = false;
  /** workers failed to start: everything runs inline */
  broken = false;
  readonly size: number;
  private readonly hardTimeoutMs: number;
  private readonly url: URL;

  constructor(opts: AiPoolOptions) {
    this.size = Math.max(0, Math.floor(opts.size));
    this.hardTimeoutMs = opts.hardTimeoutMs ?? 10_000;
    this.url = opts.workerUrl ?? new URL('./aiWorker.ts', import.meta.url);
    for (let i = 0; i < this.size; i++) this.spawn();
    if (!this.size) this.broken = true;
  }

  /** Workers running a decision, and decisions waiting for one (the saturation gauges). */
  get load() {
    return { size: this.size, busy: this.slots.filter((s) => s.job).length, queued: this.queue.length };
  }

  /** Workers that are up and accepting jobs. */
  get readyWorkers() {
    return this.slots.filter((s) => s.ready).length;
  }

  decide(req: AiRequest): Promise<AiResult> {
    return new Promise((resolve) => {
      const p = { id: this.nextId++, req, resolve };
      if (this.broken || this.closed) return this.inline(p);
      this.queue.push(p);
      this.pump();
    });
  }

  /** Drop a match's queued and running jobs (its running search finishes in the worker, unseen). */
  cancel(matchId: string) {
    this.queue = this.queue.filter((p) => {
      if (p.req.matchId !== matchId) return true;
      p.resolve({ action: null, ms: 0, where: 'worker', cancelled: true });
      return false;
    });
    for (const s of this.slots)
      if (s.job?.req.matchId === matchId) {
        s.job.resolve({ action: null, ms: 0, where: 'worker', cancelled: true });
        s.job.resolve = () => {};
      }
  }

  async close() {
    this.closed = true;
    for (const p of this.queue.splice(0)) p.resolve({ action: null, ms: 0, where: 'worker', cancelled: true });
    await Promise.all(this.slots.map((s) => this.retire(s)));
  }

  private spawn() {
    let worker: Worker;
    try {
      // the server runs its TypeScript through tsx; the worker needs the same loader
      worker = new Worker(this.url, { execArgv: [...process.execArgv.filter((a) => !a.startsWith('--cpu-prof')), '--import', tsxLoader()] });
    } catch {
      this.fail();
      return;
    }
    const slot: Slot = { worker, ready: false, job: null, timer: null };
    this.slots.push(slot);
    worker.on('message', (msg: AiReply | { ready: true }) => {
      if ('ready' in msg) {
        slot.ready = true;
        this.respawns = 0;
        this.pump();
        return;
      }
      const job = slot.job;
      if (!job || job.id !== msg.id) return;
      this.finish(slot);
      if (msg.error) this.inline(job);
      else job.resolve({ action: msg.action, ms: msg.ms, where: 'worker' });
      this.pump();
    });
    worker.on('error', () => this.lost(slot));
    worker.on('exit', () => this.lost(slot));
    worker.unref();
  }

  private finish(slot: Slot) {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = null;
    slot.job = null;
  }

  /** A worker died or failed to start: replace it, run its job inline. */
  private lost(slot: Slot) {
    const i = this.slots.indexOf(slot);
    if (i < 0) return;
    this.slots.splice(i, 1);
    const job = slot.job;
    this.finish(slot);
    if (job) this.inline(job);
    if (this.closed) return;
    if (!slot.ready) this.respawns++;
    if (this.respawns > MAX_RESPAWNS) return this.fail();
    this.spawn();
    this.pump();
  }

  private fail() {
    this.broken = true;
    for (const p of this.queue.splice(0)) this.inline(p);
  }

  private async retire(slot: Slot) {
    const i = this.slots.indexOf(slot);
    if (i >= 0) this.slots.splice(i, 1);
    this.finish(slot);
    await slot.worker.terminate().catch(() => {});
  }

  private pump() {
    for (const slot of this.slots) {
      if (!slot.ready || slot.job) continue;
      let p: Pending | undefined;
      while ((p = this.queue.shift()) && p.req.live && !p.req.live()) p.resolve({ action: null, ms: 0, where: 'worker', cancelled: true });
      if (!p) return;
      slot.job = p;
      const { matchId: _m, live: _l, ...job } = p.req;
      try {
        slot.worker.postMessage({ ...job, id: p.id } satisfies AiJob);
      } catch {
        this.finish(slot);
        this.inline(p);
        continue;
      }
      const hung = p;
      slot.timer = setTimeout(() => {
        if (slot.job !== hung) return;
        // a runaway search: abandon the worker, decide inline
        slot.job = null;
        this.inline(hung);
        void this.retire(slot).then(() => {
          if (!this.closed) this.spawn();
        });
      }, this.hardTimeoutMs);
      slot.timer.unref?.();
    }
  }

  private inline(p: Pending) {
    if (p.req.live && !p.req.live()) return p.resolve({ action: null, ms: 0, where: 'inline', cancelled: true });
    const t0 = performance.now();
    const { state, playerId, style, seed, budgetMs } = p.req;
    const action = chooseAction(state, playerId, { style, seed, budgetMs });
    p.resolve({ action, ms: performance.now() - t0, where: 'inline' });
  }
}

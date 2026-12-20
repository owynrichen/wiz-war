// Replays of shared offline results (/api/offline/results, wiz-war-vpct) run in worker threads with a server-wide
// concurrency cap, a bounded queue, a per-address limit on queued + running replays, and a time budget per replay (a
// runaway replay's worker is terminated and replaced). The size (256 KiB) and step (5,000 actions) bounds are in
// offlineResults.ts. Results carry no guest identity, so "per guest" is per client address here.
import { Worker } from 'node:worker_threads';
import type { ResultCheck } from './offlineResults.js';

export type ReplayOutcome = { kind: 'done'; check: ResultCheck } | { kind: 'busy' } | { kind: 'timeout' } | { kind: 'unavailable' };

export interface ReplayPoolOptions {
  /** concurrent replays (worker threads) */
  size?: number;
  /** replays allowed to wait; more get `busy` */
  maxQueue?: number;
  /** queued + running replays one address may have */
  perKey?: number;
  /** a replay running longer than this is abandoned */
  timeoutMs?: number;
  workerUrl?: URL;
}

interface Job {
  id: number;
  key: string;
  body: unknown;
  matchId: string;
  resolve: (o: ReplayOutcome) => void;
}
interface Slot {
  worker: Worker;
  ready: boolean;
  job: Job | null;
  timer: ReturnType<typeof setTimeout> | null;
}

function tsxLoader(): string {
  try {
    return import.meta.resolve('tsx');
  } catch {
    return 'tsx';
  }
}

export class ReplayPool {
  private slots: Slot[] = [];
  private queue: Job[] = [];
  private perKeyCount = new Map<string, number>();
  private nextId = 1;
  private closed = false;
  private failedStarts = 0;
  private readonly size: number;
  private readonly maxQueue: number;
  private readonly perKey: number;
  private readonly timeoutMs: number;
  private readonly url: URL;

  constructor(opts: ReplayPoolOptions = {}) {
    this.size = Math.max(1, Math.floor(opts.size ?? 1));
    this.maxQueue = opts.maxQueue ?? 16;
    this.perKey = opts.perKey ?? 2;
    this.timeoutMs = opts.timeoutMs ?? 5_000;
    this.url = opts.workerUrl ?? new URL('./offlineReplayWorker.ts', import.meta.url);
    for (let i = 0; i < this.size; i++) this.spawn();
  }

  get load() {
    return { size: this.size, busy: this.slots.filter((s) => s.job).length, queued: this.queue.length };
  }

  replay(key: string, body: unknown, matchId: string): Promise<ReplayOutcome> {
    return new Promise((resolve) => {
      if (this.closed || this.failedStarts > 5) return resolve({ kind: 'unavailable' });
      if (this.queue.length >= this.maxQueue || (this.perKeyCount.get(key) ?? 0) >= this.perKey) return resolve({ kind: 'busy' });
      this.perKeyCount.set(key, (this.perKeyCount.get(key) ?? 0) + 1);
      this.queue.push({
        id: this.nextId++,
        key,
        body,
        matchId,
        resolve: (o) => {
          const n = (this.perKeyCount.get(key) ?? 1) - 1;
          if (n > 0) this.perKeyCount.set(key, n);
          else this.perKeyCount.delete(key);
          resolve(o);
        },
      });
      this.pump();
    });
  }

  async close() {
    this.closed = true;
    for (const j of this.queue.splice(0)) j.resolve({ kind: 'unavailable' });
    await Promise.all(this.slots.splice(0).map((s) => this.retire(s)));
  }

  private spawn() {
    let worker: Worker;
    try {
      worker = new Worker(this.url, { execArgv: [...process.execArgv.filter((a) => !a.startsWith('--cpu-prof')), '--import', tsxLoader()] });
    } catch {
      // nothing to run the queued jobs: answer them rather than leave their requests open
      this.failedStarts = 6;
      for (const j of this.queue.splice(0)) j.resolve({ kind: 'unavailable' });
      return;
    }
    const slot: Slot = { worker, ready: false, job: null, timer: null };
    this.slots.push(slot);
    worker.on('message', (msg: { ready: true } | { id: number; result: ResultCheck }) => {
      if ('ready' in msg) {
        slot.ready = true;
        this.failedStarts = 0;
        return this.pump();
      }
      const job = slot.job;
      if (!job || job.id !== msg.id) return;
      this.clear(slot);
      job.resolve({ kind: 'done', check: msg.result });
      this.pump();
    });
    const lost = () => {
      const i = this.slots.indexOf(slot);
      if (i < 0) return;
      this.slots.splice(i, 1);
      const job = slot.job;
      this.clear(slot);
      job?.resolve({ kind: 'unavailable' });
      if (this.closed) return;
      if (!slot.ready) this.failedStarts++;
      if (this.failedStarts <= 5) this.spawn();
      else for (const j of this.queue.splice(0)) j.resolve({ kind: 'unavailable' });
      this.pump();
    };
    worker.on('error', lost);
    worker.on('exit', lost);
    worker.unref();
  }

  private clear(slot: Slot) {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = null;
    slot.job = null;
  }

  private async retire(slot: Slot) {
    this.clear(slot);
    await slot.worker.terminate().catch(() => {});
  }

  private pump() {
    for (const slot of this.slots) {
      if (!slot.ready || slot.job) continue;
      const job = this.queue.shift();
      if (!job) return;
      slot.job = job;
      try {
        slot.worker.postMessage({ id: job.id, body: job.body, matchId: job.matchId });
      } catch {
        this.clear(slot);
        job.resolve({ kind: 'unavailable' });
        continue;
      }
      slot.timer = setTimeout(() => {
        if (slot.job !== job) return;
        slot.job = null;
        job.resolve({ kind: 'timeout' });
        const i = this.slots.indexOf(slot);
        if (i >= 0) this.slots.splice(i, 1);
        void this.retire(slot).then(() => {
          if (!this.closed) this.spawn();
        });
      }, this.timeoutMs);
      slot.timer.unref?.();
    }
  }
}

// State patches (wiz-war-i3m6, protocol 5): a client that takes patches must end up with exactly the view a full
// `state` message would have carried, every time, through a whole game with an AI seat, clocks and timeouts; a
// reconnect starts again from a full view, and a `resync` gets one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyViewPatch, diffView, listActions, PATCH_PROTOCOL, type GameView } from '@wizwar/engine';
import { MatchHost, type ServerMessage } from '../src/index.js';
import { MatchManager } from '../../server/src/match.js';

class FakeClock {
  t = 1_800_000_000_000;
  private seq = 0;
  private timers = new Map<number, { at: number; fn: () => void; n: number }>();
  now = () => this.t;
  schedule = (fn: () => void, ms: number) => {
    const id = ++this.seq;
    this.timers.set(id, { at: this.t + ms, fn, n: id });
    return id;
  };
  cancel = (h: unknown) => void this.timers.delete(h as number);
  step(): boolean {
    const next = [...this.timers.entries()].sort((a, b) => a[1].at - b[1].at || a[1].n - b[1].n)[0];
    if (!next) return false;
    this.timers.delete(next[0]);
    this.t = Math.max(this.t, next[1].at);
    next[1].fn();
    return true;
  }
}

afterEach(() => vi.restoreAllMocks());

type State = Extract<ServerMessage, { t: 'state' }>;

/** Plays a scripted game; each guest's states are kept as sent (JSON text, as over the wire). */
function play(make: (o: ConstructorParameters<typeof MatchHost>[0]) => MatchHost, protocol: number, limit = 150) {
  let n = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `${(++n).toString(16).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}` as `${string}-${string}-${string}-${string}-${string}`,
  );
  vi.spyOn(performance, 'now').mockReturnValue(0);
  const clock = new FakeClock();
  const out: { to: string; text: string }[] = [];
  const host = make({ send: (to, msg) => out.push({ to, text: JSON.stringify(msg) }), now: clock.now, schedule: clock.schedule, cancel: clock.cancel, aiDelay: 10 });
  const a = host.authenticate(undefined, 'Ana').guest;
  const b = host.authenticate(undefined, 'Bo').guest;
  a.protocol = b.protocol = protocol;
  host.greet(a);
  host.greet(b);
  const m = host.create(a.id, { maxPlayers: 3, aiFill: 'casual', turnSeconds: 60, responseSeconds: 20 });
  host.join(b.id, m.id);
  host.start(a.id, m.id, 'patch-seed');
  host.tableReady(a.id, m.id);
  host.tableReady(b.id, m.id);
  for (let i = 0; i < limit && m.status === 'playing'; i++) {
    const pid = host.actor(m);
    const seat = m.seats[Number(pid?.slice(1))];
    if (i === 40) {
      // Bo reconnects mid-game, and Ana asks for a resync
      host.greet(b);
      host.resync(a.id, m.id);
    }
    if (seat?.kind === 'human' && i % 5 !== 4) {
      const acts = listActions(m.state!, pid!);
      host.action(seat.guestId, m.id, acts[acts.length - 1].action);
    } else if (!clock.step()) break;
  }
  host.shutdown();
  vi.restoreAllMocks();
  return { out, ids: [a.id, b.id] };
}

/** Each guest's views, rebuilt from full views and patches as the client does. */
function views(out: { to: string; text: string }[], id: string): { views: GameView[]; actions: unknown[]; bytes: number; patches: number } {
  const res: GameView[] = [];
  const acts: unknown[] = [];
  let base: { rev: number; view: GameView; actions: unknown[] } | null = null;
  let bytes = 0;
  let patches = 0;
  for (const o of out) {
    if (o.to !== id) continue;
    const msg = JSON.parse(o.text) as State | { t: string };
    if (msg.t !== 'state') continue;
    bytes += o.text.length;
    const st = msg as State;
    if ('patch' in st) {
      expect(base?.rev).toBe(st.base);
      base = { rev: st.rev, view: applyViewPatch(base!.view, st.patch), actions: 'actionsPatch' in st ? applyViewPatch(base!.actions, st.actionsPatch) : st.actions };
      patches++;
    } else base = { rev: st.rev ?? 0, view: st.view, actions: st.actions };
    res.push(JSON.parse(JSON.stringify(base.view)));
    // protocol 5 drops an action's English label when it has a message
    acts.push(JSON.parse(JSON.stringify(base.actions, (k, v) => (k === 'label' ? undefined : v))));
  }
  return { views: res, actions: acts, bytes, patches };
}

describe('state patches (wiz-war-i3m6)', () => {
  for (const [name, make] of [
    ['server', (o: never) => new MatchManager(o)],
    ['shared host', (o: never) => new MatchHost(o)],
  ] as const)
    it(`${name}: patched views equal full views through a game, a reconnect and a resync`, () => {
      const full = play(make, 1);
      const patched = play(make, PATCH_PROTOCOL);
      for (let g = 0; g < 2; g++) {
        const f = views(full.out, full.ids[g]);
        const p = views(patched.out, patched.ids[g]);
        expect(p.views.length).toBe(f.views.length);
        expect(p.views).toEqual(f.views);
        expect(p.actions).toEqual(f.actions);
        expect(p.patches).toBeGreaterThan(p.views.length / 2);
        // what goes over the wire: far less
        expect(p.bytes).toBeLessThan(f.bytes / 3);
        if (process.env.MEASURE) {
          const sizes = (out: { to: string; text: string }[], id: string) =>
            out.filter((o) => o.to === id && o.text.startsWith('{"t":"state"')).map((o) => [o.text.length, JSON.stringify(JSON.parse(o.text).actions ?? JSON.parse(o.text).actionsPatch).length]);
          const q = (xs: number[], k: number) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length * k)];
          const fs = sizes(full.out, full.ids[g]),
            ps = sizes(patched.out, patched.ids[g]);
          console.log(
            name,
            g,
            'full p50/p95',
            q(
              fs.map((x) => x[0]),
              0.5,
            ),
            q(
              fs.map((x) => x[0]),
              0.95,
            ),
            'patched p50/p95',
            q(
              ps.map((x) => x[0]),
              0.5,
            ),
            q(
              ps.map((x) => x[0]),
              0.95,
            ),
            'actions p50/p95',
            q(
              ps.map((x) => x[1]),
              0.5,
            ),
            q(
              ps.map((x) => x[1]),
              0.95,
            ),
          );
        }
      }
    });

  it('diffs and applies objects, arrays (grown, cut, changed) and removed fields, without touching the base', () => {
    const a = { x: 1, keep: { deep: [1, 2] }, list: [1, 2, 3], log: [{ n: 1 }], gone: 'y', u: undefined as number | undefined };
    const b = { x: 2, keep: a.keep, list: [1, 9], log: [{ n: 1 }, { n: 2 }], added: { z: null }, u: 3 };
    const before = JSON.stringify(a);
    const p = diffView(a, b)!;
    expect(p).toContainEqual([['log'], [{ n: 2 }], 'a']);
    expect(p).toContainEqual([['list'], 2, 't']);
    expect(p).toContainEqual([['gone']]);
    const c = applyViewPatch(a, JSON.parse(JSON.stringify(p)));
    expect(c).toEqual(JSON.parse(JSON.stringify(b)));
    expect(JSON.stringify(a)).toBe(before);
    // unchanged parts are shared, not copied
    expect(c.keep).toBe(a.keep);
    expect(diffView(b, structuredClone(b))).toBeNull();
    expect(() => applyViewPatch(a, [[['nope', 'deeper'], 1]])).toThrow();
  });
});

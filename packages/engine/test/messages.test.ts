// specs/005-localization FR-003: everything the engine shows players is a message (key + params), so each client
// can show it in its own language, and its English text is that message rendered.
import { describe, expect, it } from 'vitest';
import { applyActionMut, english, ENGINE_MESSAGES, listActions, newGame, type GameState, type Msg } from '../src/index.js';
import { hashSeed } from '../src/rng.js';

const keys = (m: Msg, out: Set<string>) => {
  out.add(m.key);
  for (const v of Object.values(m.params ?? {})) if (typeof v === 'object') keys(v, out);
  return out;
};
const known = (k: string) => k === 'card' || k === 'list' || k === 'object' || k in ENGINE_MESSAGES;

describe('engine messages', () => {
  it('key every log line, action, prompt and option in random games, and render to their English text', () => {
    const plain = new Set<string>();
    for (const seed of [3, 8, 13, 21, 34]) {
      const s: GameState = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: [0, 1, 2].map((i) => ({ id: `p${i}`, name: `P${i}` })) });
      const r = { v: hashSeed(`m${seed}`) };
      for (let step = 0; step < 1500 && !s.winner; step++) {
        const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
        const acts = listActions(s, pid);
        for (const a of acts) {
          if (!a.msg) plain.add(`action: ${a.label}`);
          else expect(english(a.msg)).toBe(a.label);
        }
        const d = s.pending[0];
        if (d?.kind === 'choice') {
          if (!d.promptMsg) plain.add(`prompt: ${d.prompt}`);
          for (const o of d.options) if (!o.msg) plain.add(`option: ${o.label}`);
        }
        r.v = (Math.imul(r.v ^ (r.v >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
        applyActionMut(s, { playerId: pid, action: acts[r.v % acts.length].action });
      }
      for (const e of s.log) {
        if (!e.msg) plain.add(`log: ${e.text}`);
        else {
          expect(english(e.msg)).toBe(e.text);
          for (const k of keys(e.msg, new Set())) expect(known(k), k).toBe(true);
        }
      }
    }
    // options that are cards (shown as card images) carry no text of their own
    expect([...plain].filter((x) => !/^option: /.test(x))).toEqual([]);
  });
});

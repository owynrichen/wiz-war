// The caster moves another wizard step by step (Terrify, Screaming Skull, the moveTarget block step): core, so player-made
// cards can use it without the expansion code.
import { registerChoice } from './engine.js';
import { both, m, type Msg } from './msg.js';
import { checkStep, moveOne } from './rules.js';
import { player } from './state.js';
import type { Dir, GameState, PlayerId } from './types.js';

const option = (id: string, label: Msg) => ({ id, label: both(label).text, msg: label });

/** The caster moves a wizard up to `left` squares, one step at a time ("moves as normal, per your direction"). */
export function queueMove(s: GameState, casterId: PlayerId, pid: PlayerId, left: number) {
  const t = player(s, pid);
  if (!t.alive || left <= 0) return;
  const dirs = (['N', 'E', 'S', 'W'] as Dir[]).filter((d) => checkStep(s, t, d).ok);
  if (!dirs.length) return;
  const msg = m('hex.moveTarget', { name: t.name, n: left });
  s.pending.push({
    kind: 'choice',
    playerId: casterId,
    prompt: both(msg).text,
    promptMsg: msg,
    options: [...dirs.map((d) => option(d, m('attacks.dir', { d: { N: 'north', E: 'east', S: 'south', W: 'west' }[d] }))), option('stop', m('hex.stop'))],
    handler: 'hex-move-target',
    data: { target: pid, left },
  });
}

registerChoice('hex-move-target', (s, d, [dir]) => {
  if (dir === 'stop') return;
  const t = player(s, d.data.target);
  if (!t.alive || !checkStep(s, t, dir as Dir).ok) return;
  moveOne(s, t, dir as Dir, { forced: true });
  queueMove(s, d.playerId, t.id, (d.data.left as number) - 1);
});

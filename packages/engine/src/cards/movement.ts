// Resumable movement choices (Featherweight floating, Big Man pushes).
import { step } from '../board.js';
import { registerChoice } from '../engine.js';
import { damageWizard, featherMove, moveOne, type DamageInfo } from '../rules.js';
import { player } from '../state.js';
import type { Dir } from '../types.js';

registerChoice('featherweight', (s, d, [dir]) => {
  const p = player(s, d.playerId);
  if (!p.alive) return;
  const info = d.data.info as DamageInfo;
  let left = (d.data.remaining as number) - 1;
  const st = step(s.board, p.pos, dir as Dir);
  moveOne(s, p, dir as Dir, { forced: true, noDoors: true });
  if (left > 0 && p.alive) {
    const r = featherMove(s, p.id, left, st?.dir ?? (dir as Dir), info);
    if (r.deferred) return;
    left = r.left;
  }
  // unable to move further: suffer the remaining damage normally
  if (left > 0 && p.alive) damageWizard(s, p.id, left, { ...info, raw: true });
});

registerChoice('pushed', (s, d, [dir]) => {
  const p = player(s, d.playerId);
  if (p.alive) moveOne(s, p, dir as Dir, { forced: true });
});

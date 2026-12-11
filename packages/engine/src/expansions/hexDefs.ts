// The Hexcraft hexes' effects (specs/013-malefic-curses): loaded with the expansion code (expansions/index.ts).
import { HEXES, canHexAt, discardRandom, teleportWizard } from '../hexes.js';
import { EXPANSION_STEP_RUNNERS } from '../hooks.js';
import { card, m } from '../msg.js';
import { rollDie } from '../rng.js';
import { createEffect, damageWizard, randomDir } from '../rules.js';
import { log } from '../state.js';

let teleportChain = 0;

HEXES['hex-of-pain'] = (s, p) => {
  const n = 1 + rollDie(s, { roller: p.id, purpose: 'hex-of-pain' });
  log(s, 'damage', m('hex.pain', { name: p.name, n }), p.id);
  damageWizard(s, p.id, n, { magical: true, sourceId: null, isAttack: false });
};

HEXES['hex-of-amnesia'] = (s, p) => discardRandom(s, p, rollDie(s, { roller: p.id, purpose: 'hex-of-amnesia' }));

HEXES['hex-of-lethargy'] = (s, p) => {
  const n = p.treasure ? 2 : 1;
  p.stun += n;
  log(s, 'stun', m('hex.lethargy', { name: p.name, n }), p.id);
  // on his own turn, his Move and Cast phase ends (MC-L4)
  if (s.players[s.turn.active].id === p.id && s.turn.phase === 'moveCast') s.turn.flags.endMoveCast = true;
};

HEXES['hex-of-teleportation'] = (s, p) => {
  teleportChain += 1;
  try {
    teleportWizard(s, p, randomDir(s), 3, teleportChain);
  } finally {
    teleportChain -= 1;
  }
};

// a player-made card's createHex step (custom/blocks.ts, interpreter 4): the same hexes as Hexcraft's cards
EXPANSION_STEP_RUNNERS.createHex = (s, f, step) => {
  if (f.target.kind !== 'square' || !canHexAt(s, f.target.pos)) return;
  createEffect(s, f, { tokens: null, data: { hex: step.hex } });
  log(s, 'create', m('hex.placed', { hex: card(`hexcraft-${step.hex as string}`) }), f.casterId, { pos: { ...f.target.pos } });
};

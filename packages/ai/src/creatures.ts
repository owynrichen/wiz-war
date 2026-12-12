// Creatures for the AI (Bestial Forces; specs/014-bestial-forces/creatures-design.md#4-the-ai). An activation is
// played as one compound action: the search simulates `activateCreature` followed by a greedy plan (attack the
// weakest foe in reach, else step toward the nearest one, then end), so creatures add one candidate each, not a
// branch per step. Nothing here runs in matches without creatures.
import { applyActionMut, CREATURE_RULES, type Action, type GameState, type PlayerId, type Pos } from '@wizwar/engine';

const manhattan = (a: Pos, b: Pos) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** Squares of the things a creature of `meId` wants to reach: enemy wizards, then enemy creatures. */
function foes(s: GameState, meId: PlayerId): Pos[] {
  return [...s.players.filter((p) => p.alive && p.id !== meId).map((p) => p.pos), ...(s.creatures ?? []).filter((c) => c.controller !== meId).map((c) => c.pos)];
}

function targetLife(s: GameState, t: { kind: string; playerId?: string; creatureId?: string }): number {
  if (t.kind === 'wizard') return s.players.find((p) => p.id === t.playerId)?.life ?? 99;
  if (t.kind === 'creature') return 20 + (s.creatures?.find((c) => c.id === t.creatureId)?.life ?? 99);
  return 99;
}

function hostile(s: GameState, meId: PlayerId, t: { kind: string; playerId?: string; creatureId?: string } | undefined): boolean {
  if (!t) return false;
  if (t.kind === 'wizard') return t.playerId !== meId;
  if (t.kind === 'creature') return s.creatures?.find((c) => c.id === t.creatureId)?.controller !== meId;
  return false;
}

/** The next step of the acting creature's greedy plan. Cheap: the creature's own options (CREATURE_RULES.planOptions),
 * not the full legal-action list; creature attack spells and the Genie's cast come from the search instead. */
export function creaturePlanStep(s: GameState, meId: PlayerId): Action {
  const a = s.turn.activation!;
  const c = s.creatures?.find((x) => x.id === a.creatureId);
  const end: Action = { type: 'endActivation' };
  if (!c) return end;
  const opts = CREATURE_RULES.planOptions?.(s) ?? { moves: [], attacks: [] };
  const attacks = opts.attacks.filter((x) => hostile(s, meId, (x as { target?: any }).target)).sort((x, y) => targetLife(s, (x as any).target) - targetLife(s, (y as any).target));
  if (attacks.length) return attacks[0];
  // the Genie's wish (no target): draw a card
  const wish = opts.attacks.find((x) => (x as { target?: { kind: string } }).target?.kind === 'none');
  if (wish) return wish;
  const goals = foes(s, meId);
  if (!goals.length) return end;
  const dist = (p: Pos) => Math.min(...goals.map((g) => manhattan(g, p)));
  const here = dist(c.pos);
  if (here <= 1) return end;
  let best: Action | null = null;
  let bestD = here;
  for (const mv of opts.moves) {
    const d = dist(mv.to);
    if (d < bestD) {
      bestD = d;
      best = mv.action;
    }
  }
  return best ?? end;
}

/** Play out an activation started by `activateCreature` on a scratch state (the caller resolves responses). */
export function playActivation(c: GameState, meId: PlayerId, settle: () => void) {
  for (let i = 0; i < 16 && c.turn.activation && !c.winner; i++) {
    if (c.pending.length) {
      settle();
      if (c.pending.length) return;
      continue;
    }
    applyActionMut(c, { playerId: meId, action: creaturePlanStep(c, meId) });
  }
}

/** Value of the creatures on the board for `meId`: life and closeness to foes, mine positive, enemies' negative. */
export function creatureValue(s: GameState, meId: PlayerId): number {
  let v = 0;
  for (const c of s.creatures ?? []) {
    const mine = c.controller === meId;
    const targets = mine ? foes(s, meId) : [s.players.find((p) => p.id === meId)!.pos];
    const near = targets.length ? Math.min(...targets.map((t) => manhattan(t, c.pos))) : 10;
    const worth = 8 + c.life * 2 + Math.max(0, 6 - near);
    v += mine ? worth : -worth;
  }
  return v;
}

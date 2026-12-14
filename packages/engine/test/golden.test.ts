// Golden states (specs/012-card-creator phase-4-plan.md, PR 4.1): seeded AI-vs-AI games must end in exactly the
// same states, hash for hash, as the hashes checked in. The phase 4 refactors (modifier, status and global rule
// tables) must keep every hash. A difference is a rules change: find it, don't update the hashes, unless the rules
// changed on purpose (then bump RULES_VERSION, see change-safety.md).
// Regenerate (only on purpose): GOLDEN_UPDATE=1 npx vitest run packages/engine/test/golden.test.ts
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyActionMut, newGame, withoutDieEvents, type GameState, type MatchConfig, type Target } from '../src/index.js';
import { chooseAction, type AIStyle } from '../../ai/src/index.js';

const FILE = join(__dirname, 'golden', 'states.json');
/** seed, players, AI style, actions at most: casual is fast, tactical and competitive cover the search */
const GAMES: [number, number, AIStyle, number][] = [
  [1, 2, 'casual', 400],
  [2, 3, 'casual', 400],
  [3, 4, 'casual', 400],
  [4, 2, 'tactical', 200],
  [5, 3, 'tactical', 200],
  [6, 2, 'competitive', 80],
  [7, 2, 'casual', 600],
  [8, 4, 'casual', 600],
  [9, 3, 'tactical', 300],
];

/** Malefic Curses (MC-5.2): each school, mixes, the teleport option on and off, and Custom Spellbook with Black
 * Cantrip. The server and AI load the expansion code eagerly (this file); the client's on-demand path is covered by
 * packages/client/test/expansionRestore.test.ts. */
type Extra = Partial<Pick<MatchConfig, 'schools' | 'options' | 'spellbooks' | 'expansions' | 'deck'>>;
const MC: [string, number, number, AIStyle, number, Extra][] = [
  ['hexcraft', 20, 2, 'casual', 400, { schools: ['Hexcraft', 'Elemental', 'Mentalism'] }],
  ['chaos', 21, 3, 'casual', 400, { schools: ['Chaos', 'Conjuring', 'Mutation'] }],
  ['necromancy', 22, 4, 'casual', 400, { schools: ['Necromancy', 'Alchemy', 'Thaumaturgy'] }],
  ['all-three', 23, 3, 'tactical', 200, { schools: ['Hexcraft', 'Chaos', 'Necromancy'] }],
  ['mix-teleport-off', 24, 2, 'casual', 400, { schools: ['Hexcraft', 'Necromancy', 'Mentalism', 'Conjuring'] }],
  ['mix-teleport-on', 24, 2, 'casual', 400, { schools: ['Hexcraft', 'Necromancy', 'Mentalism', 'Conjuring'], options: { teleportRule: true } }],
  [
    'spellbook',
    25,
    4,
    'casual',
    400,
    {
      spellbooks: {
        groups: [
          { players: ['s0', 's2'], cantrip: 'White Cantrip', schools: ['Hexcraft', 'Elemental', 'Mentalism'] },
          { players: ['s1', 's3'], cantrip: 'Black Cantrip', schools: ['Chaos', 'Necromancy', 'Conjuring'] },
        ],
      },
    },
  ],
];

/** Bestial Forces (BF-5.2): each school, all three, and a mix with Malefic Curses. */
const BF: [string, number, number, AIStyle, number, Extra][] = [
  ['mythology', 30, 2, 'casual', 400, { schools: ['Mythology', 'Elemental', 'Conjuring'], expansions: ['bestial-forces'] }],
  ['totem', 31, 3, 'casual', 400, { schools: ['Totem', 'Mutation', 'Alchemy'], expansions: ['bestial-forces'] }],
  ['draconic', 32, 4, 'casual', 400, { schools: ['Draconic', 'Thaumaturgy', 'Mentalism'], expansions: ['bestial-forces'] }],
  ['all-three', 33, 3, 'tactical', 200, { schools: ['Mythology', 'Totem', 'Draconic'], expansions: ['bestial-forces'] }],
  ['with-malefic', 34, 2, 'casual', 400, { schools: ['Mythology', 'Hexcraft', 'Draconic'], expansions: ['bestial-forces', 'malefic-curses'] }],
];

/** Classic Grimoire (specs/019, 420k.12): alone with base schools, all-Grimoire-heavy mixes, with both expansions,
 * under Custom Spellbook, and with the 9th edition preset's options. */
const CG: [string, number, number, AIStyle, number, Extra][] = [
  ['mix', 50, 2, 'casual', 400, { schools: ['Grimoire', 'Elemental', 'Mentalism'], expansions: ['classic-grimoire'] }],
  ['mix', 51, 3, 'tactical', 200, { schools: ['Grimoire', 'Conjuring', 'Thaumaturgy'], expansions: ['classic-grimoire'] }],
  ['four', 52, 4, 'casual', 400, { schools: ['Grimoire', 'Alchemy', 'Mutation', 'Elemental'], expansions: ['classic-grimoire'] }],
  ['with-both', 53, 3, 'casual', 400, { schools: ['Grimoire', 'Hexcraft', 'Mythology'], expansions: ['classic-grimoire', 'malefic-curses', 'bestial-forces'] }],
  [
    'spellbook',
    54,
    2,
    'casual',
    400,
    {
      expansions: ['classic-grimoire'],
      spellbooks: {
        groups: [
          { players: ['s0'], cantrip: 'White Cantrip', schools: ['Grimoire', 'Elemental', 'Mentalism'] },
          { players: ['s1'], cantrip: 'White Cantrip', schools: ['Conjuring', 'Mutation', 'Thaumaturgy'] },
        ],
      },
    },
  ],
  [
    'preset',
    55,
    2,
    'casual',
    400,
    {
      schools: ['Grimoire', 'Elemental', 'Conjuring'],
      expansions: ['classic-grimoire'],
      options: { heavyItems: true, permanentCreations: true, refillHand: true, treasuresOnLair: true, reattackAfterCounter: true },
    },
  ],
  ['ninth-deck', 56, 3, 'casual', 400, { deck: 'ninth-edition', expansions: ['classic-grimoire'] }],
  [
    'ninth-deck-preset',
    57,
    2,
    'tactical',
    200,
    { deck: 'ninth-edition', expansions: ['classic-grimoire'], options: { heavyItems: true, permanentCreations: true, refillHand: true, treasuresOnLair: true, reattackAfterCounter: true } },
  ],
];

/** 9th edition options (specs/018, wiz-war-420k): base games with one option on, then all of them together. */
const NINTH: [string, number, number, AIStyle, number, MatchConfig['options']][] = [
  ['refill', 40, 2, 'casual', 400, { refillHand: true }],
  ['refill', 41, 3, 'tactical', 200, { refillHand: true }],
  ['lair', 42, 2, 'casual', 400, { treasuresOnLair: true }],
  ['lair', 43, 4, 'tactical', 200, { treasuresOnLair: true }],
  ['reattack', 44, 2, 'casual', 400, { reattackAfterCounter: true }],
  ['reattack', 45, 3, 'tactical', 200, { reattackAfterCounter: true }],
];

const hash = (s: GameState) =>
  createHash('sha256')
    .update(JSON.stringify(withoutDieEvents(s)))
    .digest('hex')
    .slice(0, 32);

function play(seed: number, players: number, style: AIStyle, max: number, extra?: Extra, options?: MatchConfig['options']) {
  const base = { seed: `golden-${seed}`, side: seed % 2 ? 'A' : 'B', players: Array.from({ length: players }, (_, i) => ({ id: `s${i}`, name: `G${i}` })) } as const;
  const s = newGame(extra ? { ...base, ...extra, expansions: extra.expansions ?? ['malefic-curses'] } : options ? { ...base, options } : base);
  const marks: string[] = [];
  for (let i = 0; i < max && !s.winner; i++) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const a = chooseAction(s, pid, { style, seed: seed * 1000 + i });
    if (!a) break;
    applyActionMut(s, { playerId: pid, action: a });
    if ((i + 1) % 50 === 0) marks.push(hash(s));
  }
  return { seq: withoutDieEvents(s).seq, final: hash(s), marks };
}

/** Scripted expansion scenes (wiz-war-g57v): a creature, a hex, Prismatic Mist, a Boneyard and a Skull Servant on a
 * sector that Rotate Sector then turns by each amount. The AI rarely rotates a sector, so this pins it directly. */
function rotateScene(rot: number) {
  const s = newGame({
    seed: 'golden-rotate',
    side: 'A',
    players: [
      { id: 's0', name: 'G0' },
      { id: 's1', name: 'G1' },
    ],
    expansions: ['malefic-curses', 'bestial-forces'],
  });
  s.turn.active = 0;
  for (const p of s.players) {
    s.discard.push(...p.hand);
    p.hand = [];
    s.turnsTaken[p.id] = 2;
  }
  Object.assign(s.turn, { phase: 'moveCast', movement: 3, baseSpeed: 3, attacks: 0, flags: {} });
  s.pending = [];
  for (const e of Object.values(s.board.edges)) if (!e.outer) e.kind = 'open';
  s.players[1].pos = { x: 12, y: 12 };
  let n = 0;
  const cast = (defId: string, target: Target, params?: Record<string, unknown>, dice: number[] = []) => {
    const id = `g${++n}`;
    s.cards[id] = { id, defId };
    s.players[0].hand.push(id);
    s.dice = dice;
    s.turn.movement = 3;
    applyActionMut(s, { playerId: 's0', action: { type: 'cast', cardId: id, target, ...(params ? { params } : {}) } });
    while (s.pending[0]?.kind === 'respond') applyActionMut(s, { playerId: s.pending[0].playerId, action: { type: 'respond', cardId: null } });
  };
  const sq = (x: number, y: number): Target => ({ kind: 'square', pos: { x, y } });
  cast('hexcraft-hex-of-pain', sq(0, 1));
  cast('chaos-prismatic-mist', sq(4, 0));
  cast('necromancy-boneyard', sq(3, 2));
  cast('necromancy-skull-servant', sq(2, 4));
  cast('totem-summon-totem-spirit', sq(1, 2), undefined, [3]);
  cast('cantrip-rotate-sector', { kind: 'sector', index: 0 }, { rot });
  return { seq: withoutDieEvents(s).seq, final: hash(s), marks: [] as string[] };
}

describe('golden seeded AI games', () => {
  const update = !!process.env.GOLDEN_UPDATE;
  const expected = update ? {} : (JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, ReturnType<typeof play>>);
  const got: Record<string, ReturnType<typeof play>> = {};
  const all: [string, number, number, AIStyle, number, Extra | undefined, MatchConfig['options']?][] = [
    ...GAMES.map(([seed, players, style, max]) => [`${seed}-${players}p-${style}`, seed, players, style, max, undefined] as [string, number, number, AIStyle, number, undefined]),
    ...MC.map(([name, seed, players, style, max, extra]) => [`mc-${name}-${seed}-${players}p-${style}`, seed, players, style, max, extra] as [string, number, number, AIStyle, number, Extra]),
    ...BF.map(([name, seed, players, style, max, extra]) => [`bf-${name}-${seed}-${players}p-${style}`, seed, players, style, max, extra] as [string, number, number, AIStyle, number, Extra]),
    ...CG.map(([name, seed, players, style, max, extra]) => [`cg-${name}-${seed}-${players}p-${style}`, seed, players, style, max, extra] as [string, number, number, AIStyle, number, Extra]),
    ...NINTH.map(
      ([name, seed, players, style, max, options]) =>
        [`9e-${name}-${seed}-${players}p-${style}`, seed, players, style, max, undefined, options] as [string, number, number, AIStyle, number, undefined, MatchConfig['options']],
    ),
  ];
  for (const rot of [1, 2, 3]) {
    const key = `scripted-rotate-expansions-${rot * 90}`;
    it(key, () => {
      got[key] = rotateScene(rot);
      if (update) writeFileSync(FILE, JSON.stringify({ ...JSON.parse(readFileSync(FILE, 'utf8').trim() || '{}'), [key]: got[key] }, null, 1) + '\n');
      else expect(got[key]).toEqual(expected[key]);
    });
  }
  for (const [key, seed, players, style, max, extra, options] of all) {
    it(
      key,
      () => {
        got[key] = play(seed, players, style, max, extra, options);
        if (update) writeFileSync(FILE, JSON.stringify({ ...JSON.parse(readFileSync(FILE, 'utf8').trim() || '{}'), [key]: got[key] }, null, 1) + '\n');
        else expect(got[key]).toEqual(expected[key]);
      },
      120_000,
    );
  }
});

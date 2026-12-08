// Golden states (specs/012-card-creator phase-4-plan.md, PR 4.1): seeded AI-vs-AI games must end in exactly the
// same states, hash for hash, as the hashes checked in. The phase 4 refactors (modifier, status and global rule
// tables) must keep every hash. A difference is a rules change: find it, don't update the hashes, unless the rules
// changed on purpose (then bump RULES_VERSION, see change-safety.md).
// Regenerate (only on purpose): GOLDEN_UPDATE=1 npx vitest run packages/engine/test/golden.test.ts
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyActionMut, newGame, type GameState } from '../src/index.js';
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

const hash = (s: GameState) => createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 32);

function play(seed: number, players: number, style: AIStyle, max: number) {
  const s = newGame({ seed: `golden-${seed}`, side: seed % 2 ? 'A' : 'B', players: Array.from({ length: players }, (_, i) => ({ id: `s${i}`, name: `G${i}` })) });
  const marks: string[] = [];
  for (let i = 0; i < max && !s.winner; i++) {
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    const a = chooseAction(s, pid, { style, seed: seed * 1000 + i });
    if (!a) break;
    applyActionMut(s, { playerId: pid, action: a });
    if ((i + 1) % 50 === 0) marks.push(hash(s));
  }
  return { seq: s.seq, final: hash(s), marks };
}

describe('golden seeded AI games', () => {
  const update = !!process.env.GOLDEN_UPDATE;
  const expected = update ? {} : (JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, ReturnType<typeof play>>);
  const got: Record<string, ReturnType<typeof play>> = {};
  for (const [seed, players, style, max] of GAMES) {
    const key = `${seed}-${players}p-${style}`;
    it(
      key,
      () => {
        got[key] = play(seed, players, style, max);
        if (update) writeFileSync(FILE, JSON.stringify({ ...JSON.parse(readFileSync(FILE, 'utf8').trim() || '{}'), [key]: got[key] }, null, 1) + '\n');
        else expect(got[key]).toEqual(expected[key]);
      },
      120_000,
    );
  }
});

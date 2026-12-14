import { installCustomCards, newGame, type CustomCard } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { chooseAction, lastSearch } from '../src/index.js';

// Player-made cards with the v6 expansion steps (wiz-war-hyq5): the AI plays them through its usual search, with a
// teleported foe's landings capped like Teleport Foe's so a decision stays within budget.
const tp: CustomCard = {
  schema: 'wizwar-card@1',
  id: 'u-aiv6telep1',
  name: 'Fling',
  look: { school: 'Elemental', illustration: 'Fireball' },
  type: 'attack',
  types: ['attack'],
  range: 'los',
  ranges: ['los'],
  duration: 'instant',
  traits: [],
  energyValue: null,
  copies: 1,
  text: '',
  behavior: {
    kind: 'blocks',
    cast: {
      target: { kind: 'wizard', range: 'los' },
      steps: [
        { do: 'teleportTarget', distance: 4 },
        { do: 'damage', amount: 1 },
      ],
    },
  },
};

describe('AI with v6 building blocks', () => {
  it('decides within budget with a many-landing teleport card in hand', () => {
    installCustomCards([tp]);
    const s = newGame({
      seed: 4,
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
      customCards: { pack: { schema: 'wizwar-pack@1', interpreter: 6, name: 'P', description: '', look: 'Elemental', cards: [tp] }, mode: 'addToDeck' },
    });
    s.turnsTaken.p0 = 2;
    s.turnsTaken.p1 = 2;
    s.turn.phase = 'moveCast';
    s.turn.movement = 3;
    s.pending = [];
    const me = s.players.find((p) => p.id === 'p0')!;
    s.players.find((p) => p.id === 'p1')!.pos = { x: me.pos.x + 1, y: me.pos.y };
    s.cards.x1 = { id: 'x1', defId: tp.id };
    me.hand.push('x1');
    const a = chooseAction(s, 'p0', { style: 'tactical', seed: 1 });
    expect(a).toBeTruthy();
    expect(lastSearch.sims).toBeLessThanOrEqual(120);
  });
});

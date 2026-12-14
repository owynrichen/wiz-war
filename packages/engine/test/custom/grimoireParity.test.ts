// Parity (wiz-war-bf9s group 6): each Classic Grimoire card re-expressed as building blocks does what the card does.
// Both run on the same board from the same seed, cast the same way; the board, the wizards and the statuses must match.
import { describe, expect, it } from 'vitest';
import { installCustomCards, type Ability, type BlocksBehavior, type CardType, type CustomCard, type GameState, type Range } from '../../src/index.js';
import { edgeKeyOf } from '../../src/board.js';
import { hasStatus } from '../../src/statuses.js';
import { baseSpeed } from '../../src/rules.js';
import { act, clearWalls, give, P, pass, place, setup } from '../helpers.js';

let n = 0;
function blocks(type: CardType, range: NonNullable<Range>, b: Omit<BlocksBehavior, 'kind'>, extra: Partial<CustomCard> = {}): CustomCard {
  const c: CustomCard = {
    schema: 'wizwar-card@1',
    id: `u-parity${String(++n).padStart(4, '0')}`,
    name: 'Parity',
    look: { school: 'Elemental', illustration: 'Fireball' },
    type,
    types: [type],
    range: type === 'item' && !b.item?.uses ? 'caster' : range,
    ranges: [type === 'item' && !b.item?.uses ? 'caster' : range],
    duration: type === 'item' ? 'permanent' : 'instant',
    traits: [],
    energyValue: null,
    copies: 1,
    text: '',
    behavior: { kind: 'blocks', ...b },
    ...extra,
  };
  installCustomCards([c]);
  return c;
}
const cast = (target: Ability['target'], steps: Ability['steps']) => ({ cast: { target, steps } });

/** What the parity compares: wizards, homes, sectors, seams, door locks and curtains, objects and statuses. */
function snapshot(s: GameState) {
  return {
    players: s.players.map((p) => ({ id: p.id, pos: p.pos, life: p.life, alive: p.alive, treasure: p.treasure, shrunk: hasStatus(s, p.id, 'shrunk'), speed: baseSpeed(s, p) })),
    homes: s.board.homes,
    sectors: s.board.sectors.map((x) => x.origin),
    seams: s.board.closedSeams ?? [],
    edges: Object.values(s.board.edges)
      .filter((e) => e.overlay || e.unlocked)
      .map((e) => `${e.key}:${e.overlay ?? ''}:${e.unlocked ? 'u' : ''}`)
      .sort(),
    movement: s.turn.movement,
    treasures: s.treasures.map((t) => t.pos),
  };
}

/** A Grimoire-rules board: open floor, seams closed unless the test opens them. */
function board(seed = 7, arrange?: (s: GameState) => void) {
  const s = setup(2, seed);
  s.config = { ...s.config, expansions: ['classic-grimoire'] };
  clearWalls(s);
  s.board.closedSeams = ['we', 'ns'];
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 4, y: 2 });
  arrange?.(s);
  return s;
}

type Play = (s: GameState, cardId: string) => void;
/** Play the base card on one board and the block card on another, and compare. */
function parity(base: string, custom: CustomCard, play: Play, arrange?: (s: GameState) => void, playCustom: Play = play) {
  const a = board(7, arrange);
  const b = board(7, arrange);
  play(a, give(a, 'p0', base));
  playCustom(b, give(b, 'p0', custom.id));
  expect(snapshot(b)).toEqual(snapshot(a));
}
const on =
  (target: object, extra: object = {}): Play =>
  (s, id) => {
    act(s, 'p0', { type: 'cast', cardId: id, target, ...extra } as never);
    pass(s);
  };
const self = on({ kind: 'wizard', playerId: 'p0' });

describe('Classic Grimoire cards as building blocks (parity)', () => {
  it('Swap Sectors', () => {
    const c = blocks('neutral', 'anywhere', cast({ kind: 'sector' }, [{ do: 'swapSectors' }]));
    parity('grimoire-swap-sectors', c, on({ kind: 'sector', index: 0 }, { params: { with: 1 } }));
  });

  it('Trade Lairs', () => {
    const c = blocks('neutral', 'los', cast({ kind: 'wizard', range: 'los' }, [{ do: 'tradeLairs' }]));
    parity('grimoire-trade-lairs', c, on({ kind: 'wizard', playerId: 'p1' }), (s) => place(s, 'p0', s.board.homes.p0));
  });

  it('Abolish Portals and Renew Portals', () => {
    const close = blocks('neutral', 'anywhere', cast({ kind: 'seam' }, [{ do: 'closeSeam' }]), { duration: 'permanent', traits: ['Global'] });
    const open = blocks('neutral', 'anywhere', cast({ kind: 'board' }, [{ do: 'openSeams' }]), { traits: ['Global'] });
    const unseal = (s: GameState) => void delete s.board.closedSeams;
    parity('grimoire-abolish-portals', close, on({ kind: 'none' }, { params: { seam: 'we' } }), unseal);
    const closeThenOpen =
      (closer: string): Play =>
      (s, id) => {
        on({ kind: 'none' }, { params: { seam: 'ns' } })(s, give(s, 'p0', closer));
        on({ kind: 'none' })(s, id);
      };
    parity('grimoire-renew-portals', open, closeThenOpen('grimoire-abolish-portals'), unseal, closeThenOpen(close.id));
  });

  it('Wall of Water', () => {
    const c = blocks('neutral', 'caster', cast({ kind: 'self' }, [{ do: 'waterWave' }]), { traits: ['Water'] });
    parity('grimoire-wall-of-water', c, self, (s) => {
      place(s, 'p1', { x: 3, y: 2 });
      s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].kind = 'wall';
    });
  });

  it('Wall of Shadow', () => {
    const c = blocks('neutral', 'los', cast({ kind: 'edge', range: 'los', is: 'open' }, [{ do: 'shadowWall' }]), { duration: 'permanent', traits: ['Creation'] });
    parity('grimoire-wall-of-shadow', c, on({ kind: 'edge', key: edgeKeyOf({ x: 3, y: 2 }, 'E') }));
  });

  it('Remove Lock', () => {
    const c = blocks('neutral', 'adjacent', cast({ kind: 'edge', range: 'adjacent', is: 'wallOrDoor' }, [{ do: 'unlockDoor' }]));
    const key = edgeKeyOf({ x: 2, y: 2 }, 'E');
    parity('grimoire-remove-lock', c, on({ kind: 'edge', key }), (s) => Object.assign(s.board.edges[key], { kind: 'door', homeOf: 'p1' }));
  });

  it('Shrink', () => {
    const c = blocks('neutral', 'caster', cast({ kind: 'self' }, [{ do: 'status', status: 'shrunk' }]), { duration: 'temporary' });
    parity('grimoire-shrink', c, self);
  });

  it('Ugly', () => {
    const c = blocks('neutral', 'caster', cast({ kind: 'self' }, [{ do: 'ugly' }]), { traits: ['Curse'] });
    parity('grimoire-ugly', c, self, (s) => {
      for (const d of ['W', 'E', 'S'] as const) s.board.edges[edgeKeyOf({ x: 4, y: 3 }, d)].kind = 'wall';
    });
  });

  it('Teleport Foe', () => {
    const c = blocks('attack', 'los', cast({ kind: 'wizard', range: 'los' }, [{ do: 'teleportTarget', distance: { energy: true } }]));
    const play: Play = (s, id) => on({ kind: 'wizard', playerId: 'p1' }, { params: { to: { x: 4, y: 4 } }, energyCardIds: [give(s, 'p0', 'conjuring-energy-4')] })(s, id);
    parity('grimoire-teleport-foe', c, play);
  });

  it('Drag (a wizard)', () => {
    const c = blocks('attack', 'los', cast({ kind: 'wizard', range: 'los' }, [{ do: 'drag', distance: { energy: true } }]));
    const play: Play = (s, id) => on({ kind: 'wizard', playerId: 'p1' }, { energyCardIds: [give(s, 'p0', 'conjuring-energy-4')] })(s, id);
    parity('grimoire-drag', c, play, (s) => place(s, 'p1', { x: 7, y: 2 }));
  });

  it('Shadowstone (a lifesteal item)', () => {
    const c = blocks('item', 'caster', { item: { modifiers: [{ stat: 'lifesteal', add: 1 }] } }, { traits: ['Magic Stone'] });
    const play = (): Play => (s, id) => {
      const p = P(s, 'p0');
      p.hand = p.hand.filter((x) => x !== id);
      p.items.push(id);
      p.life = 10;
      place(s, 'p1', { x: 3, y: 2 });
      s.dice = [4, 4];
      act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } } as never);
      pass(s);
    };
    parity('grimoire-shadowstone', c, play());
  });

  it('Dagger (punch for 3, or thrown for 3 and dropped)', () => {
    const c = blocks(
      'item',
      'los',
      {
        item: { modifiers: [{ stat: 'punchDamage', add: 3 }], uses: [{ target: { kind: 'wizardOrObject', range: 'los' }, steps: [{ do: 'damage', amount: 3, physical: true }, { do: 'throwSelf' }] }] },
      },
      { traits: ['Weapon', 'Thrown Weapon'] },
    );
    const carry = (s: GameState, id: string) => {
      const p = P(s, 'p0');
      p.hand = p.hand.filter((x) => x !== id);
      p.items.push(id);
    };
    const punch: Play = (s, id) => {
      carry(s, id);
      place(s, 'p1', { x: 3, y: 2 });
      act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } } as never);
      pass(s);
    };
    parity('grimoire-dagger', c, punch);
    const thrown: Play = (s, id) => {
      carry(s, id);
      act(s, 'p0', { type: 'useItem', cardId: id, target: { kind: 'wizard', playerId: 'p1' }, ...(s.cards[id].defId.startsWith('u-') ? { params: { use: 0 } } : {}) } as never);
      pass(s);
      expect(s.objects.some((o) => o.kind === 'item' && o.cardId === id && o.pos.x === 4)).toBe(true);
    };
    parity('grimoire-dagger', c, thrown);
  });

  it('Reflection and Heal', () => {
    const refl = blocks('counter', 'anywhere', { counter: { target: { kind: 'frame', of: 'targetsMe' }, steps: [{ do: 'reflect' }] } });
    const heal = blocks('counter', 'caster', { counter: { target: { kind: 'frame', of: 'targetsMe' }, steps: [{ do: 'healInstead' }] } }, { range: 'anywhere', ranges: ['anywhere'] });
    const answer =
      (counterDef: string): Play =>
      (s) => {
        P(s, 'p1').life = 10;
        const k = give(s, 'p1', counterDef);
        act(s, 'p0', { type: 'cast', cardId: give(s, 'p0', 'elemental-fireball'), target: { kind: 'wizard', playerId: 'p1' } });
        act(s, 'p1', { type: 'respond', cardId: k, target: { kind: 'spell', frameId: s.stack[0].id } });
        pass(s);
      };
    parity('grimoire-reflection', refl, answer('grimoire-reflection'), undefined, answer(refl.id));
    parity('grimoire-heal', heal, answer('grimoire-heal'), undefined, answer(heal.id));
  });

  it('Power Run', () => {
    const c = blocks('neutral', 'caster', cast({ kind: 'self' }, [{ do: 'lifeForMove', amount: 3 }]));
    parity('grimoire-power-run', c, on({ kind: 'wizard', playerId: 'p0' }, { params: { n: 3 } }), undefined, self);
  });
});

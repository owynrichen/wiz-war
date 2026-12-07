import { describe, expect, it } from 'vitest';
import tutorialText from '../../../data/locales/en.tutorial.json';
import rulesText from '../../../data/locales/en.rules.json';
import clips from '../../../data/art/clips.json';
import {
  CARD_DEFS,
  RuleError,
  TUTORIALS,
  TutorialRun,
  baseSpeed,
  checkMet,
  formatMessage,
  maxDraw,
  newGame,
  replayMatch,
  stepMissed,
  tutorialConfig,
  victoryPoints,
  type Action,
  type GameState,
  type Tutorial,
  type TutorialCheck,
} from '../src/index.js';
import { rollDie } from '../src/rng.js';
import { act, P, setup } from './helpers.js';

const TEXT = tutorialText as Record<string, string>;
const basic = TUTORIALS.basic;
const names = { you: 'Ada', grimbald: TEXT['tutorial.name.grimbald'], morwen: TEXT['tutorial.name.morwen'] };

const start = () => new TutorialRun(basic, names);
const me = (r: TutorialRun) => P(r.state, 'you');
const grim = (r: TutorialRun) => P(r.state, 'grimbald');
const handCard = (r: TutorialRun, defId: string) => {
  const id = me(r).hand.find((c) => r.state.cards[c].defId === defId);
  if (!id) throw new Error(`no ${defId} in hand`);
  return id;
};

/** Three steps toward home, end the turn, then the last step and drop the treasure. */
function goHome(r: TutorialRun) {
  for (const dir of ['N', 'W', 'N'] as const) r.act({ type: 'move', dir });
  r.act({ type: 'endMoveCast' });
  r.act({ type: 'draw', count: maxDraw(r.state, me(r)) });
  r.act({ type: 'move', dir: 'W' });
  r.act({ type: 'drop', treasure: true });
}

/** Play the basic tutorial to the start of `stepId`, the way the lessons ask. */
function playTo(stepId: string): TutorialRun {
  const r = start();
  const moves: [string, () => void][] = [
    ['welcome', () => r.next()],
    ['move', () => (['E', 'S', 'E'] as const).forEach((dir) => r.act({ type: 'move', dir }))],
    ['endPhase', () => (r.act({ type: 'endMoveCast' }), r.act({ type: 'draw', count: 2 }))],
    ['counter', () => r.act({ type: 'respond', cardId: handCard(r, 'conjuring-shield'), target: { kind: 'spell', frameId: r.state.stack[0].id } })],
    ['attack', () => r.act({ type: 'cast', cardId: handCard(r, 'elemental-fireball'), target: { kind: 'wizard', playerId: 'grimbald' } })],
    ['treasure', () => (r.act({ type: 'move', dir: 'S' }), r.act({ type: 'pickUp', treasureId: 't-grimbald-0' }))],
    ['endTurn', () => r.act({ type: 'draw', count: 2 })],
    ['energy', () => r.act({ type: 'cast', cardId: handCard(r, 'cantrip-create-wall'), target: { kind: 'edge', key: 'h:4,3' } })],
    ['items', () => r.act({ type: 'cast', cardId: handCard(r, 'alchemy-speedstone'), target: { kind: 'none' } })],
    ['home', () => goHome(r)],
  ];
  for (const [id, play] of moves) {
    if (r.step!.id === stepId) return r;
    expect(r.step!.id).toBe(id);
    play();
  }
  expect(r.step!.id).toBe(stepId);
  return r;
}

describe('tutorial data', () => {
  const all = Object.values(TUTORIALS);

  it('has the basic tutorial with 11 lessons ending in a choice', () => {
    expect(basic.steps).toHaveLength(11);
    expect(basic.steps.map((s) => s.id)).toEqual(['welcome', 'move', 'endPhase', 'counter', 'attack', 'treasure', 'endTurn', 'energy', 'items', 'home', 'next']);
    expect(basic.steps.at(-1)!.end?.choices.map((c) => c.id)).toEqual(['advanced', 'match', 'rules']);
    expect(basic.deathAllowed).toBe(false);
  });

  for (const t of all)
    describe(t.id, () => {
      it('names every text key in en.tutorial.json, and the English formats with its params', () => {
        const keys = [
          t.title,
          ...t.players.flatMap((p) => (p.name ? [p.name] : [])),
          ...t.steps.flatMap((s) => [s.title, s.say, ...stepMissed(s).map((m) => m.say), ...(s.restart ? [s.restart.say] : []), ...(s.end?.choices.map((c) => c.label) ?? [])]),
        ];
        for (const k of keys) {
          expect(TEXT[k], k).toBeTypeOf('string');
          expect(k.startsWith('tutorial.')).toBe(true);
        }
        for (const s of t.steps) {
          const params = Object.fromEntries(
            Object.entries(s.params ?? {}).map(([k, v]) => [k, typeof v === 'string' && t.players.some((p) => p.id === v) ? (names[v as keyof typeof names] ?? v) : v]),
          );
          for (const key of [s.say, ...stepMissed(s).map((m) => m.say), s.restart?.say].filter((k): k is string => !!k)) {
            const named = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'string' && CARD_DEFS[v] ? CARD_DEFS[v].name : v]));
            const out = formatMessage(TEXT[key], named, 'en', String);
            expect(out, key).not.toMatch(/[{}]/);
          }
        }
      });

      it('links real rules sections and guide clips, with unique step ids', () => {
        const ids = new Set<string>();
        for (const s of t.steps) {
          expect(ids.has(s.id), s.id).toBe(false);
          ids.add(s.id);
          for (const sec of s.rules) expect((rulesText as Record<string, string>)[`rules.${sec}.title`], sec).toBeTypeOf('string');
          expect(clips.clips, s.clip).toContain(s.clip);
        }
      });

      it('names real cards and players everywhere', () => {
        const pids = new Set(t.players.map((p) => p.id));
        expect(t.players.filter((p) => !p.scripted)).toHaveLength(1);
        const cards: string[] = [...(t.scenario.deckTop ?? [])];
        for (const [pid, sp] of Object.entries(t.scenario.players ?? {})) {
          expect(pids.has(pid), pid).toBe(true);
          cards.push(...(sp.hand ?? []), ...(sp.items ?? []));
          if (!t.deathAllowed) expect(sp.minLife, `${pid} cannot die`).toBeGreaterThanOrEqual(1);
        }
        for (const [pid, sc] of Object.entries(t.scripts)) {
          expect(t.players.find((p) => p.id === pid)?.scripted, pid).toBe(true);
          for (const turn of sc.turns) for (const a of turn.actions) if ('card' in a) cards.push(a.card);
        }
        for (const s of t.steps) for (const h of s.highlight) if (h.kind === 'card') cards.push(h.card);
        for (const c of cards) expect(CARD_DEFS[c], c).toBeDefined();
      });
    });
});

describe('scenario setup', () => {
  const cfg = () => tutorialConfig(basic, names);

  it('builds a fixed board, hands and deck, the same every time', () => {
    const a = newGame(cfg());
    const b = newGame(cfg());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.board.sectors.map((s) => [s.sectorId, s.rotation])).toEqual([
      ['blue-A', 0],
      ['red-A', 0],
    ]);
    expect(a.players[a.turn.active].id).toBe('you');
    expect(P(a, 'you').hand.map((c) => a.cards[c].defId)).toEqual(basic.scenario.players!.you.hand);
    expect(P(a, 'grimbald').hand.map((c) => a.cards[c].defId)).toEqual(basic.scenario.players!.grimbald.hand);
    expect(
      a.deck
        .slice(-4)
        .reverse()
        .map((c) => a.cards[c].defId),
    ).toEqual(basic.scenario.deckTop);
    expect(a.treasures.find((t) => t.id === 't-grimbald-0')!.pos).toEqual({ x: 4, y: 4 });
    expect(a.victoryPoints).toBe(1);
    // every card instance is in exactly one place
    const placed = [...a.deck, ...a.discard, ...a.players.flatMap((p) => [...p.hand, ...p.items])];
    expect(new Set(placed).size).toBe(placed.length);
    expect(placed.length).toBe(Object.keys(a.cards).length);
  });

  it('leaves a normal match unchanged (no scenario)', () => {
    const plain = {
      seed: 99,
      side: 'A' as const,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    const s = newGame(plain);
    expect(s.dice).toBeUndefined();
    expect(s.minLife).toBeUndefined();
    expect(s.players.every((p) => p.hand.length === 5)).toBe(true);
  });

  it('keeps a scenario colour from clashing with the shuffled ones', () => {
    for (let seed = 0; seed < 20; seed++) {
      const s = newGame({
        seed,
        side: 'A',
        players: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
          { id: 'c', name: 'C' },
        ],
        scenario: { players: { b: { color: 'green' } } },
      });
      expect(P(s, 'b').color).toBe('green');
      expect(new Set(s.players.map((p) => p.color)).size).toBe(3);
    }
  });

  it('uses fixed dice first, then the seeded dice', () => {
    const s = newGame({ ...cfg(), scenario: { ...cfg().scenario, dice: [4, 1, 3] } });
    expect([rollDie(s), rollDie(s), rollDie(s)]).toEqual([4, 1, 3]);
    const r = rollDie(s);
    expect(r).toBeGreaterThanOrEqual(1);
    expect(r).toBeLessThanOrEqual(4);
  });

  it('places wizards, sets life and items, and rejects unknown names', () => {
    const s = newGame({
      ...cfg(),
      scenario: { players: { you: { pos: { x: 4, y: 3 }, life: 9, items: ['alchemy-speedstone'] } } },
    });
    expect(P(s, 'you').pos).toEqual({ x: 4, y: 3 });
    expect(P(s, 'you').life).toBe(9);
    expect(baseSpeed(s, P(s, 'you'))).toBe(4);
    expect(() => newGame({ ...cfg(), scenario: { players: { nobody: {} } } })).toThrow(/unknown player/);
    expect(() => newGame({ ...cfg(), scenario: { deckTop: ['no-such-card'] } })).toThrow(/unknown card/);
    expect(() => newGame({ ...cfg(), scenario: { treasures: { 'you:7': { x: 0, y: 0 } } } })).toThrow(/unknown treasure/);
  });

  it('a wizard with minLife takes damage but cannot die', () => {
    const s = setup();
    s.minLife = { p1: 1 };
    s.turnsTaken.p0 = 3;
    const p1 = P(s, 'p1');
    p1.life = 3;
    const fb = 'fb';
    s.cards[fb] = { id: fb, defId: 'elemental-fireball' };
    P(s, 'p0').hand.push(fb);
    P(s, 'p0').pos = { ...p1.pos };
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    expect(p1.alive).toBe(true);
    expect(p1.life).toBe(1);
  });

  it('replays from the config alone', () => {
    const r = playTo('next');
    const rec = {
      format: 'wizwar-replay' as const,
      version: 1 as const,
      id: 'x',
      name: 'x',
      serverVersion: 't',
      createdAt: 0,
      config: tutorialConfig(basic, names),
      seats: [],
      actions: r.actions,
      winner: r.state.winner,
    };
    const { state, error } = replayMatch(rec);
    expect(error).toBeNull();
    expect(JSON.stringify(state)).toBe(JSON.stringify(r.state));
  });
});

describe('basic tutorial playthrough', () => {
  it('plays all 11 lessons in order and wins', () => {
    const r = start();
    const s = () => r.state;

    // 1. Welcome: Grimbald waits while the guide talks
    expect(r.step!.id).toBe('welcome');
    expect(me(r).pos).toEqual({ x: 2, y: 2 });
    expect(grim(r).pos).toEqual({ x: 7, y: 2 });
    r.next();

    // 2. Moving and doors: three steps, through your door
    expect(r.step!.id).toBe('move');
    r.act({ type: 'move', dir: 'E' });
    r.act({ type: 'move', dir: 'S' });
    expect(r.step!.id).toBe('move');
    r.act({ type: 'move', dir: 'E' });
    expect(me(r).pos).toEqual({ x: 4, y: 3 });

    // 3. Ending a phase and drawing: Zot! comes next
    expect(r.step!.id).toBe('endPhase');
    r.act({ type: 'endMoveCast' });
    expect(r.step!.id).toBe('endPhase');
    r.act({ type: 'draw', count: 2 });
    expect(me(r).hand.map((c) => s().cards[c].defId)).toContain('cantrip-zot');

    // 4. Grimbald walks into view and casts Zot!; you counter with Shield
    expect(r.step!.id).toBe('counter');
    expect(grim(r).pos).toEqual({ x: 4, y: 2 });
    expect(s().pending[0]).toMatchObject({ kind: 'respond', playerId: 'you' });
    expect(s().stack[0].defId).toBe('cantrip-zot');
    r.act({ type: 'respond', cardId: handCard(r, 'conjuring-shield'), target: { kind: 'spell', frameId: s().stack[0].id } });
    expect(me(r).life).toBe(15);

    // 5. Your turn again: Fireball at Grimbald
    expect(r.step!.id).toBe('attack');
    expect(s().players[s().turn.active].id).toBe('you');
    expect(s().turn.phase).toBe('moveCast');
    r.act({ type: 'cast', cardId: handCard(r, 'elemental-fireball'), target: { kind: 'wizard', playerId: 'grimbald' } });
    expect(grim(r).life).toBe(10);

    // 6. Take the treasure (ends your move); Grimbald's next turn is quiet
    expect(r.step!.id).toBe('treasure');
    r.act({ type: 'move', dir: 'S' });
    r.act({ type: 'pickUp', treasureId: 't-grimbald-0' });
    expect(me(r).treasure).toBe('t-grimbald-0');
    expect(s().turn.phase).toBe('discardDraw');

    // 7. End your turn: the guide waits on the draw (wiz-war-n8h)
    expect(r.step!.id).toBe('endTurn');
    r.act({ type: 'draw', count: 2 });

    // 8. Energy: Grimbald's turn has passed, wall him off
    expect(r.step!.id).toBe('energy');
    expect(s().players[s().turn.active].id).toBe('you');
    expect(grim(r).pos).toEqual({ x: 4, y: 2 });
    r.act({ type: 'cast', cardId: handCard(r, 'cantrip-create-wall'), target: { kind: 'edge', key: 'h:4,3' } });
    expect(s().board.edges['h:4,3'].kind).toBe('wall');

    // 8. Items: Speedstone, speed 4
    expect(r.step!.id).toBe('items');
    r.act({ type: 'cast', cardId: handCard(r, 'alchemy-speedstone'), target: { kind: 'none' } });
    expect(baseSpeed(s(), me(r))).toBe(4);

    // 9. Home: three steps this turn; Grimbald idles; speed 4 next turn, home, drop the treasure
    expect(r.step!.id).toBe('home');
    for (const dir of ['N', 'W', 'N'] as const) r.act({ type: 'move', dir });
    expect(() => r.act({ type: 'move', dir: 'W' })).toThrow(RuleError);
    r.act({ type: 'endMoveCast' });
    r.act({ type: 'draw', count: maxDraw(r.state, me(r)) });
    expect(s().players[s().turn.active].id).toBe('you');
    expect(s().turn.movement).toBe(4);
    r.act({ type: 'move', dir: 'W' });
    expect(me(r).pos).toEqual({ x: 2, y: 2 });
    r.act({ type: 'drop', treasure: true });
    expect(s().winner).toBe('you');
    expect(victoryPoints(s(), me(r))).toBe(1);

    // 10. What next
    expect(r.step!.id).toBe('next');
    expect(r.status).toBe('playing');
    r.next();
    expect(r.status).toBe('done');
    expect(me(r).alive && grim(r).alive).toBe(true);
  });

  it('after the treasure pickup the guide asks you to end your turn and waits for it (wiz-war-n8h)', () => {
    const r = playTo('treasure');
    r.act({ type: 'move', dir: 'S' });
    r.act({ type: 'pickUp', treasureId: 't-grimbald-0' });
    expect(r.step!.id).toBe('endTurn');
    expect(r.scriptedTurn).toBe(false);
    expect(r.step!.id).toBe('endTurn');
    r.act({ type: 'draw', count: 2 });
    expect(r.step!.id).toBe('energy');
    expect(r.state.players[r.state.turn.active].id).toBe('you');
  });

  it('boosting a second Fireball also completes the energy lesson', () => {
    const r = playTo('energy');
    r.act({ type: 'cast', cardId: handCard(r, 'elemental-fireball'), target: { kind: 'wizard', playerId: 'grimbald' }, energyCardIds: [handCard(r, 'alchemy-energy-4')] });
    expect(r.step!.id).toBe('items');
    expect(grim(r).alive).toBe(true);
  });

  it('passing on the Zot! misses the counter lesson; Next moves on and you survive', () => {
    const r = playTo('counter');
    r.act({ type: 'respond', cardId: null });
    expect(r.step!.id).toBe('counter');
    expect(r.missed).toBe(true);
    expect(me(r).life).toBe(14);
    // the game waits for the guide
    expect(r.state.players[r.state.turn.active].id).toBe('grimbald');
    r.next();
    expect(r.step!.id).toBe('attack');
    expect(r.state.players[r.state.turn.active].id).toBe('you');
  });

  it('other legal actions leave the step in place; illegal ones throw', () => {
    const r = playTo('move');
    r.act({ type: 'move', dir: 'E' });
    r.act({ type: 'move', dir: 'W' });
    expect(r.step!.id).toBe('move');
    expect(() => r.act({ type: 'move', dir: 'W' })).toThrow(RuleError);
    expect(r.step!.id).toBe('move');
  });

  it('Next does nothing on a step that needs an action; Skip moves on; Leave stops', () => {
    const r = playTo('move');
    r.next();
    expect(r.step!.id).toBe('move');
    r.skip();
    expect(r.step!.id).toBe('endPhase');
    r.leave();
    expect(r.status).toBe('left');
    r.skip();
    expect(r.step!.id).toBe('endPhase');
  });

  it('skipping ahead still lets Grimbald take his scripted turn', () => {
    const r = start();
    r.next();
    r.skip(); // move
    r.skip(); // endPhase
    expect(r.step!.id).toBe('counter');
    r.act({ type: 'endMoveCast' });
    r.act({ type: 'draw', count: 2 });
    // Grimbald can't see you from his corridor at home: his Zot! is skipped, he ends his turn
    expect(r.state.players[r.state.turn.active].id).toBe('you');
    expect(me(r).life).toBe(15);
  });

  it('nobody can die, even if Grimbald is attacked again and again', () => {
    const r = playTo('energy');
    r.state.turnsTaken.you = 99;
    for (const defId of ['elemental-fireball', 'cantrip-zot']) {
      r.state.turn.attacks = 0;
      r.act({ type: 'cast', cardId: handCard(r, defId), target: { kind: 'wizard', playerId: 'grimbald' }, ...(defId === 'cantrip-zot' ? { params: { mode: 'damage' } } : {}) });
    }
    expect(grim(r).alive).toBe(true);
    expect(grim(r).life).toBeGreaterThanOrEqual(1);
  });
});

describe('step checks', () => {
  const s0 = (): GameState => newGame(tutorialConfig(basic, names));
  const check = (s: GameState, c: TutorialCheck, since = 0) => checkMet(s, c, since);

  it('event checks only look after the step began', () => {
    const s = s0();
    act(s, 'you', { type: 'move', dir: 'E' });
    const c: TutorialCheck = { kind: 'event', type: 'move', player: 'you' };
    const moved = s.log.some((e) => e.type === 'move');
    expect(check(s, c)).toBe(moved);
    expect(check(s, c, s.seq)).toBe(false);
  });

  it('combines checks', () => {
    const s = s0();
    expect(check(s, { kind: 'turn', player: 'you', phase: 'moveCast' })).toBe(true);
    expect(check(s, { kind: 'turn', player: 'grimbald' })).toBe(false);
    expect(check(s, { kind: 'settled' })).toBe(true);
    expect(check(s, { kind: 'all', of: [{ kind: 'settled' }, { kind: 'turn', player: 'grimbald' }] })).toBe(false);
    expect(check(s, { kind: 'any', of: [{ kind: 'settled' }, { kind: 'turn', player: 'grimbald' }] })).toBe(true);
    expect(check(s, { kind: 'next' })).toBe(false);
    expect(check(s, { kind: 'winner', player: 'you' })).toBe(false);
    expect(check(s, { kind: 'dead', player: 'grimbald' })).toBe(false);
    expect(check(s, { kind: 'speed', player: 'you', atLeast: 3 })).toBe(true);
    expect(check(s, { kind: 'hasItem', player: 'you', card: 'speedstone' })).toBe(false);
    expect(check(s, { kind: 'carrying', player: 'you' })).toBe(false);
  });
});

describe('format serves the advanced tutorial', () => {
  /** A three-wizard tutorial where death is allowed and two scripted wizards act (and fight) on their own. */
  const advanced: Tutorial = {
    ...structuredClone(basic),
    id: 'test-advanced',
    deathAllowed: true,
    players: [
      { id: 'you', scripted: false },
      { id: 'grimbald', name: 'tutorial.name.grimbald', scripted: true },
      { id: 'morwen', scripted: true },
    ],
    match: { ...basic.match, victoryPoints: 2 },
    scenario: {
      first: 'grimbald',
      dice: [2],
      players: {
        you: { color: 'blue', rotation: 0, hand: ['elemental-energy-4'], turnsTaken: 1, life: 4 },
        grimbald: { color: 'red', rotation: 0, pos: { x: 4, y: 0 }, hand: ['elemental-fireball'], turnsTaken: 1 },
        morwen: { color: 'green', rotation: 0, pos: { x: 4, y: 2 }, hand: ['elemental-fireball', 'conjuring-shield'], turnsTaken: 1, life: 2 },
      },
    },
    scripts: {
      grimbald: { turns: [{ actions: [{ type: 'cast', card: 'elemental-fireball', target: { kind: 'wizard', playerId: 'morwen' } }] }] },
      morwen: { turns: [], respond: [{ card: 'conjuring-shield' }] },
    },
    steps: [
      { id: 'watch', title: 'tutorial.basic.welcome.title', say: 'tutorial.basic.welcome.say', highlight: [], rules: [], clip: 'idle', complete: { kind: 'event', type: 'cast', player: 'grimbald' } },
      { id: 'death', title: 'tutorial.basic.welcome.title', say: 'tutorial.basic.welcome.say', highlight: [], rules: [], clip: 'death', complete: { kind: 'dead', player: 'you' } },
      { id: 'end', title: 'tutorial.basic.next.title', say: 'tutorial.basic.next.say', highlight: [], rules: [], clip: 'idle', complete: { kind: 'next' }, end: { choices: [] } },
    ],
  };
  const n3 = { ...names, morwen: 'Morwen' };

  it('runs several scripted wizards, scripted counters, and allows death', () => {
    const r = new TutorialRun(advanced, n3);
    // Grimbald fireballs Morwen, who shields (5 - 3 = 2 damage from 2 life): she dies
    expect(P(r.state, 'morwen').alive).toBe(false);
    expect(r.state.log.some((e) => e.type === 'counter' && e.playerId === 'morwen')).toBe(true);
    expect(r.step!.id).toBe('death');
    expect(r.state.players[r.state.turn.active].id).toBe('you');
    expect(r.state.dice).toEqual([2]);
    // you concede: death is allowed here
    r.act({ type: 'concede' } as Action);
    expect(me(r).alive).toBe(false);
    expect(r.step!.id).toBe('end');
  });
});

describe('advanced tutorial', () => {
  const adv = TUTORIALS.advanced;
  const run = () => new TutorialRun(adv, names);
  const who = (r: TutorialRun, id: string) => P(r.state, id);
  const active = (r: TutorialRun) => r.state.players[r.state.turn.active].id;
  const spell = (r: TutorialRun) => ({ kind: 'spell' as const, frameId: r.state.stack.at(-1)!.id });
  const draw = (r: TutorialRun) => r.act({ type: 'draw', count: maxDraw(r.state, me(r)) });

  it('has 10 lessons, three wizards, a 2-point win and one deadly lesson that restarts', () => {
    expect(adv.steps.map((s) => s.id)).toEqual(['welcome', 'boost', 'portal', 'durations', 'evade', 'opponents', 'infighting', 'ambush', 'win', 'next']);
    expect(adv.match.victoryPoints).toBe(2);
    expect(adv.deathAllowed).toBe(true);
    expect(adv.players.filter((p) => p.scripted).map((p) => p.id)).toEqual(['grimbald', 'morwen']);
    const deadly = adv.steps.filter((s) => s.mortal?.length);
    expect(deadly.map((s) => s.id)).toEqual(['ambush']);
    for (const s of deadly) {
      expect(s.restart?.when).toEqual({ kind: 'dead', player: 'you' });
      for (const pid of s.mortal!) expect(adv.scenario.players![pid].minLife, pid).toBe(1);
    }
    expect(adv.steps.at(-1)!.end?.choices.map((c) => c.id)).toEqual(['match', 'rules']);
    // you start with one stolen treasure at home
    const s = newGame(tutorialConfig(adv, names));
    expect(victoryPoints(s, P(s, 'you'))).toBe(1);
    expect(s.board.portals).toHaveLength(2);
    expect(s.minLife).toEqual({ you: 1 });
  });

  /** Play to the start of `stepId` the way the lessons ask. */
  function playTo(stepId: string): TutorialRun {
    const r = run();
    const moves: [string, () => void][] = [
      ['welcome', () => r.next()],
      ['boost', () => (r.act({ type: 'boost', cardId: handCard(r, 'elemental-energy-4') }), (['S', 'S', 'E', 'E'] as const).forEach((dir) => r.act({ type: 'move', dir })))],
      ['portal', () => r.act({ type: 'move', dir: 'S' })],
      ['durations', () => (r.act({ type: 'cast', cardId: handCard(r, 'thaumaturgy-invisible'), target: { kind: 'wizard', playerId: 'you' } }), r.act({ type: 'endMoveCast' }), draw(r))],
      [
        'evade',
        () => (
          r.act({ type: 'endMoveCast' }),
          draw(r),
          r.act({ type: 'respond', cardId: handCard(r, 'thaumaturgy-invisible'), target: { kind: 'wizard', playerId: 'you' } }),
          r.act({ type: 'respond', cardId: null })
        ),
      ],
      ['opponents', () => ((['E', 'W'] as const).forEach((dir) => r.act({ type: 'move', dir })), r.act({ type: 'endMoveCast' }))],
      ['infighting', () => draw(r)],
    ];
    for (const [id, play] of moves) {
      if (r.step!.id === stepId) return r;
      expect(r.step!.id).toBe(id);
      play();
    }
    expect(r.step!.id).toBe(stepId);
    return r;
  }

  it('plays all 10 lessons in order and wins', () => {
    const r = run();
    expect(r.step!.id).toBe('welcome');
    expect(me(r).pos).toEqual({ x: 5, y: 2 });
    r.next();

    // 2. boost: Energy 4 on movement, four squares (more than speed 3) to the portal
    expect(r.step!.id).toBe('boost');
    r.act({ type: 'boost', cardId: handCard(r, 'elemental-energy-4') });
    expect(r.state.turn.movement).toBe(7);
    for (const dir of ['S', 'S', 'E'] as const) r.act({ type: 'move', dir });
    expect(r.step!.id).toBe('boost');
    r.act({ type: 'move', dir: 'E' });
    expect(me(r).pos).toEqual({ x: 7, y: 4 });

    // 3. the portal takes you to Morwen's sector
    expect(r.step!.id).toBe('portal');
    r.act({ type: 'move', dir: 'S' });
    expect(me(r).pos).toEqual({ x: 4, y: 7 });

    // 4. Invisible lasts until your next turn
    expect(r.step!.id).toBe('durations');
    r.act({ type: 'cast', cardId: handCard(r, 'thaumaturgy-invisible'), target: { kind: 'wizard', playerId: 'you' } });
    expect(r.state.effects.some((e) => e.casterId === 'you' && e.tokens === 1)).toBe(true);
    r.act({ type: 'endMoveCast' });
    expect(r.step!.id).toBe('durations');
    draw(r);
    expect(r.state.effects).toEqual([]);
    expect(who(r, 'grimbald').pos).toEqual({ x: 6, y: 4 });
    expect(who(r, 'morwen').pos).toEqual({ x: 4, y: 6 });

    // 5. Grimbald comes through the portal and attacks; Invisible as a counter, the die says evade
    expect(r.step!.id).toBe('evade');
    expect(active(r)).toBe('you');
    r.act({ type: 'endMoveCast' });
    draw(r);
    expect(who(r, 'grimbald').pos).toEqual({ x: 4, y: 7 });
    expect(r.state.pending[0]).toMatchObject({ kind: 'respond', playerId: 'you' });
    r.act({ type: 'respond', cardId: handCard(r, 'thaumaturgy-invisible'), target: { kind: 'wizard', playerId: 'you' } });
    r.act({ type: 'respond', cardId: null });
    expect(r.state.log.some((e) => e.type === 'evade' && e.playerId === 'you')).toBe(true);
    expect(me(r).life).toBe(6);

    // 6. both can see you: back through the portal and aside
    expect(r.step!.id).toBe('opponents');
    expect(who(r, 'morwen').pos).toEqual({ x: 4, y: 7 });
    expect(active(r)).toBe('you');
    r.act({ type: 'move', dir: 'E' });
    expect(me(r).pos).toEqual({ x: 7, y: 4 });
    r.act({ type: 'move', dir: 'W' });
    r.act({ type: 'endMoveCast' });

    // 7. Grimbald fireballs Morwen while you're away
    expect(r.step!.id).toBe('infighting');
    draw(r);
    expect(who(r, 'morwen').life).toBe(3);

    // 8. Morwen's ambush: Full Shield cancels it
    expect(r.step!.id).toBe('ambush');
    expect(r.state.minLife).toEqual({});
    expect(who(r, 'morwen').pos).toEqual({ x: 7, y: 4 });
    expect(r.state.stack.at(-1)!.defId).toBe('thaumaturgy-powerthrust');
    r.act({ type: 'respond', cardId: handCard(r, 'thaumaturgy-full-shield'), target: spell(r) });
    expect(me(r).life).toBe(6);

    // 9. finish Morwen: a kill is a point, with the treasure at home that's two
    expect(r.step!.id).toBe('win');
    expect(r.state.minLife).toEqual({ you: 1 });
    expect(active(r)).toBe('you');
    r.act({ type: 'cast', cardId: handCard(r, 'elemental-fireball'), target: { kind: 'wizard', playerId: 'morwen' } });
    expect(r.state.winner).toBe('you');
    expect(victoryPoints(r.state, me(r))).toBe(2);

    // 10. what next
    expect(r.step!.id).toBe('next');
    r.next();
    expect(r.status).toBe('done');
    expect(r.restarts).toBe(0);
  });

  it('dying in the ambush ends the lesson; Next restarts it from just before the ambush', () => {
    const r = playTo('ambush');
    const before = JSON.stringify(r.state);
    const actionsBefore = r.actions.length;
    r.act({ type: 'respond', cardId: null });
    expect(me(r).alive).toBe(false);
    expect(r.fallen).toBe(true);
    expect(r.step!.id).toBe('ambush');
    expect(who(r, 'morwen').killVP).toBe(1);
    // the game waits for the guide
    expect(r.state.winner).toBeNull();
    r.next();
    expect(r.fallen).toBe(false);
    expect(r.restarts).toBe(1);
    expect(r.step!.id).toBe('ambush');
    expect(me(r).alive).toBe(true);
    expect(JSON.stringify(r.state)).toBe(before);
    expect(r.actions).toHaveLength(actionsBefore);

    // a Shield is enough this time (7 damage - 3)
    r.act({ type: 'respond', cardId: handCard(r, 'conjuring-shield'), target: spell(r) });
    if (r.state.pending[0]?.kind === 'respond') r.act({ type: 'respond', cardId: null });
    expect(me(r).life).toBe(2);
    expect(r.step!.id).toBe('win');
    r.act({ type: 'cast', cardId: handCard(r, 'elemental-fireball'), target: { kind: 'wizard', playerId: 'morwen' } });
    expect(r.state.winner).toBe('you');

    // the surviving run replays from the config alone
    const rec = {
      format: 'wizwar-replay' as const,
      version: 1 as const,
      id: 'x',
      name: 'x',
      serverVersion: 't',
      createdAt: 0,
      config: tutorialConfig(adv, names),
      seats: [],
      actions: r.actions,
      winner: r.state.winner,
    };
    const { state, error } = replayMatch(rec);
    expect(error).toBeNull();
    expect(state.winner).toBe('you');
    expect(JSON.stringify(state.players)).toBe(JSON.stringify(r.state.players));
  });

  it('the ambush starts passable even if both shields were spent and life is low', () => {
    const r = playTo('infighting');
    const shields = me(r).hand.filter((c) => ['thaumaturgy-full-shield', 'conjuring-shield'].includes(r.state.cards[c].defId));
    me(r).hand = me(r).hand.filter((c) => !shields.includes(c));
    r.state.discard.push(...shields);
    me(r).life = 2;
    draw(r);
    expect(r.step!.id).toBe('ambush');
    expect(me(r).life).toBe(6);
    const defs = () => me(r).hand.map((c) => r.state.cards[c].defId);
    expect(defs()).toEqual(expect.arrayContaining(['thaumaturgy-full-shield', 'conjuring-shield', 'elemental-fireball']));

    // die, restart from the snapshot: still holding both shields
    r.act({ type: 'respond', cardId: null });
    expect(r.fallen).toBe(true);
    r.next();
    expect(me(r).alive).toBe(true);
    expect(me(r).life).toBe(6);
    expect(defs()).toEqual(expect.arrayContaining(['thaumaturgy-full-shield', 'conjuring-shield']));
    r.act({ type: 'respond', cardId: handCard(r, 'thaumaturgy-full-shield'), target: spell(r) });
    expect(r.step!.id).toBe('win');
    r.act({ type: 'cast', cardId: handCard(r, 'elemental-fireball'), target: { kind: 'wizard', playerId: 'morwen' } });
    expect(r.state.winner).toBe('you');
  });

  it('you cannot die outside the ambush', () => {
    const r = playTo('evade');
    r.act({ type: 'endMoveCast' });
    draw(r);
    me(r).life = 2;
    r.act({ type: 'respond', cardId: null });
    expect(me(r).alive).toBe(true);
    expect(me(r).life).toBe(1);
    expect(r.missed).toBe(true);
  });

  it('Skip on a fall restarts, then moves on with you alive', () => {
    const r = playTo('ambush');
    r.act({ type: 'respond', cardId: null });
    expect(r.fallen).toBe(true);
    r.skip();
    expect(r.step!.id).toBe('win');
    expect(me(r).alive).toBe(true);
    expect(r.state.minLife).toEqual({ you: 1 });
  });

  it('restart does nothing outside a restartable step', () => {
    const r = playTo('opponents');
    const before = JSON.stringify(r.state);
    r.restart();
    expect(JSON.stringify(r.state)).toBe(before);
    expect(r.restarts).toBe(0);
  });
});

describe('paced runs (the client)', () => {
  /** Play every scripted action one tick at a time, as the client does with its delay. */
  const drain = (r: TutorialRun) => {
    let n = 0;
    while (r.scriptedTurn) {
      expect(r.tick()).toBe(true);
      expect(++n).toBeLessThan(500);
    }
    expect(r.tick()).toBe(false);
    return n;
  };

  it('waits for tick() between scripted actions and ends where an unpaced run does', () => {
    const fast = new TutorialRun(basic, names);
    const slow = new TutorialRun(basic, names, undefined, { paced: true });
    const both = (f: (r: TutorialRun) => void) => {
      f(fast);
      f(slow);
      drain(slow);
      expect(slow.step!.id).toBe(fast.step!.id);
      expect(JSON.stringify(slow.state)).toBe(JSON.stringify(fast.state));
    };
    both((r) => r.next());
    for (const dir of ['E', 'S', 'E'] as const) both((r) => r.act({ type: 'move', dir }));
    both((r) => r.act({ type: 'endMoveCast' }));
    // Grimbald's turn is played tick by tick: several actions, each its own tick
    slow.act({ type: 'draw', count: 2 });
    fast.act({ type: 'draw', count: 2 });
    expect(slow.state.pending).toEqual([]);
    expect(drain(slow)).toBeGreaterThan(3);
    expect(slow.step!.id).toBe('counter');
    expect(JSON.stringify(slow.state)).toBe(JSON.stringify(fast.state));
  });

  it('never ticks while the guide is talking', () => {
    const r = new TutorialRun(basic, names, undefined, { paced: true });
    expect(r.step!.complete.kind).toBe('next');
    expect(r.scriptedTurn).toBe(false);
    expect(r.tick()).toBe(false);
  });
});

describe('card names in tutorial text', () => {
  it('are params naming the card, filled by the language in use', () => {
    const ambush = TUTORIALS.advanced.steps.find((x) => x.id === 'ambush')!;
    expect(ambush.params).toMatchObject({ fullShield: 'thaumaturgy-full-shield', shield: 'conjuring-shield' });
    // no card's English name is typed into a line
    for (const [k, v] of Object.entries(TEXT))
      if (k.endsWith('.say') || k.endsWith('.missed') || k.endsWith('.fallen')) expect(v, k).not.toMatch(/\b(Fireball|Shield|Zot!|Speedstone|Invisible|Create Wall)\b/);
  });
});

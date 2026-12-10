// The Expansions: Malefic Curses lesson (wiz-war-pjh.3): flash energy, a hex, the teleport rule and random energy,
// played as asked, off script, and with random legal deviations.
import { describe, expect, it } from 'vitest';
import tutorialText from '../../../data/locales/en.tutorial.json';
import { TUTORIALS, TutorialRun, listActions, maxDraw, replayMatch, tutorialConfig, type Action } from '../src/index.js';
import { P } from './helpers.js';

const TEXT = tutorialText as Record<string, string>;
const names = { you: 'Ada', grimbald: TEXT['tutorial.name.grimbald'] };
const start = () => new TutorialRun(TUTORIALS['malefic-curses'], names);
const handCard = (r: TutorialRun, defId: string) => {
  const id = P(r.state, 'you').hand.find((c) => r.state.cards[c].defId === defId);
  if (!id) throw new Error(`no ${defId} in hand`);
  return id;
};

/** The lesson played as the guide asks. */
function play(r: TutorialRun) {
  expect(r.step!.id).toBe('welcome');
  r.next();
  expect(r.step!.id).toBe('random');
  // flash energy never boosts speed; the random energy card does, rolling the fixed 3 (+2)
  expect(listActions(r.state, 'you').filter((a) => a.kind === 'boost')).toHaveLength(1);
  const before = r.state.turn.movement;
  r.act({ type: 'boost', cardId: handCard(r, 'chaos-random-energy-2') });
  expect(r.state.turn.movement).toBe(before + 5);
  expect(r.step!.id).toBe('flash');
  r.act({ type: 'cast', cardId: handCard(r, 'elemental-fireball'), target: { kind: 'wizard', playerId: 'grimbald' }, energyCardIds: [handCard(r, 'hexcraft-flash-energy-6')] });
  expect(r.step!.id).toBe('hex');
  r.act({ type: 'cast', cardId: handCard(r, 'hexcraft-hex-of-teleportation'), target: { kind: 'square', pos: { x: 3, y: 2 } }, energyCardIds: [] });
  expect(r.step!.id).toBe('trigger');
  r.act({ type: 'move', dir: 'E' });
  expect(r.step!.id).toBe('teleport');
}

describe('Expansions: Malefic Curses lesson', () => {
  it('is an expansion match with seven lessons ending in a choice', () => {
    const t = TUTORIALS['malefic-curses'];
    expect(t.match.expansions).toEqual(['malefic-curses']);
    expect(tutorialConfig(t, names).expansions).toEqual(['malefic-curses']);
    expect(t.steps.map((s) => s.id)).toEqual(['welcome', 'random', 'flash', 'hex', 'trigger', 'teleport', 'next']);
    expect(t.steps.at(-1)!.end?.choices.map((c) => c.id)).toEqual(['match', 'rules']);
  });

  it('plays every lesson in order: random energy, flash energy, a hex, the teleport over the wall', () => {
    const r = start();
    play(r);
    // the hex threw you three squares west, over the wall between (2,2) and (1,2)
    expect(P(r.state, 'you').pos).toEqual({ x: 0, y: 2 });
    expect(r.state.log.some((e) => e.type === 'hex' && e.playerId === 'you')).toBe(true);
    r.next();
    expect(r.step!.id).toBe('next');
    expect(r.trace.some((e) => e.scripted)).toBe(false);
    const { error } = replayMatch({ config: tutorialConfig(r.tutorial, names), actions: r.actions } as never);
    expect(error).toBeNull();
  });

  it('ending the turn early: a hint first, then each own-turn lesson is missed with its line and the lesson still ends', () => {
    const r = start();
    r.next();
    expect(r.hint({ type: 'endMoveCast' })).toBe('tutorial.guard.endTurn');
    r.act({ type: 'endMoveCast' });
    r.act({ type: 'draw', count: maxDraw(r.state, P(r.state, 'you')) });
    expect(r.missedSay).toBe('tutorial.mc.random.missed');
    for (let i = 0; i < 12 && !r.step!.end; i++) {
      if (r.missed || r.step!.complete.kind === 'next') r.next();
      else {
        const legal = listActions(r.state, 'you');
        if (legal.some((a) => a.kind === 'draw')) r.act({ type: 'draw', count: maxDraw(r.state, P(r.state, 'you')) });
        else r.skip();
      }
    }
    expect(r.step!.id).toBe('next');
  });

  for (let seed = 1; seed <= 12; seed++)
    it(`random legal deviations #${seed} keep the guide's text and reach the end`, () => {
      let x = seed * 7919;
      const rand = () => ((x = (x * 1103515245 + 12345) >>> 0) % 1_000_000) / 1_000_000;
      const r = start();
      for (let i = 0; i < 80 && r.status === 'playing' && !r.step!.end; i++) {
        const st = r.step!;
        expect(TEXT[st.say], st.say).toBeTruthy();
        if (r.missedSay) expect(TEXT[r.missedSay], r.missedSay).toBeTruthy();
        if (r.missed || st.complete.kind === 'next' || rand() < 0.15) {
          if (r.missed || st.complete.kind === 'next') r.next();
          else r.skip();
          continue;
        }
        const legal = listActions(r.state, 'you');
        if (!legal.length) {
          r.skip();
          continue;
        }
        const a: Action = legal[Math.floor(rand() * legal.length)].action;
        if (r.hint(a)) r.hint(a);
        r.act(a);
        expect(r.state.winner ?? null).toBeNull();
      }
      expect(r.step!.end).toBeTruthy();
    });
});

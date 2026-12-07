// Off-script tutorial play (wiz-war-3e3.4.2.10): every lesson of both tutorials played the way players really play
// (acting before reading, extra moves, a different order, passing, other cards and targets, ending the turn early,
// double presses), checking that the guide and the board stay in step: the guide never asks for a goal already
// reached, scripted wizards never act while the guide is talking, a step that can't be done as asked says so and
// moves on, and following the guide afterwards always reaches the end (never stuck). A seeded fuzz adds random
// legal deviations at random points.
import { describe, expect, it } from 'vitest';
import { chooseAction } from '@wizwar/ai';
import tutorialText from '../../../data/locales/en.tutorial.json';
import { RuleError, TUTORIALS, TutorialRun, checkMet, listActions, maxDraw, replayMatch, tutorialConfig, type Action, type Dir, type GameState, type Target } from '../src/index.js';

const TEXT = tutorialText as Record<string, string>;
const names = { you: 'Ada', grimbald: 'Grimbald', morwen: 'Morwen' };
const me = (s: GameState) => s.players.find((p) => p.id === 'you')!;
const active = (s: GameState) => s.players[s.turn.active].id;
const held = (s: GameState, defId: string) => me(s).hand.find((c) => s.cards[c].defId === defId);
const at = (s: GameState) => `${me(s).pos.x},${me(s).pos.y}`;

/** The lesson's intended actions for the current step (the guide's request), most wanted first. */
function intent(r: TutorialRun): Action[] {
  const s = r.state;
  const pend = s.pending[0];
  const myTurn = active(s) === 'you' && !s.stack.length && !pend;
  const moveCast = myTurn && s.turn.phase === 'moveCast';
  const out: Action[] = [];
  const cast = (defId: string, target: Target) => {
    const c = held(s, defId);
    if (c && moveCast) out.push({ type: 'cast', cardId: c, target });
  };
  const respond = (defId: string, target?: Target) => {
    const c = held(s, defId);
    if (c && pend?.kind === 'respond' && pend.playerId === 'you') out.push({ type: 'respond', cardId: c, target: target ?? { kind: 'spell', frameId: s.stack.at(-1)!.id } });
  };
  const walk = (route: Record<string, Dir>) => {
    const d = route[at(s)];
    if (d && moveCast) out.push({ type: 'move', dir: d });
  };
  switch (`${r.tutorial.id}.${r.step!.id}`) {
    case 'basic.move':
      walk({ '2,2': 'E', '3,2': 'S', '3,3': 'E' });
      break;
    case 'basic.counter':
      respond('conjuring-shield');
      break;
    case 'basic.attack':
      cast('elemental-fireball', { kind: 'wizard', playerId: 'grimbald' });
      break;
    case 'basic.treasure':
      walk({ '4,3': 'S' });
      if (moveCast && at(s) === '4,4') out.push({ type: 'pickUp', treasureId: 't-grimbald-0' });
      break;
    case 'basic.energy':
      cast('cantrip-create-wall', { kind: 'edge', key: 'h:4,3' });
      break;
    case 'basic.items':
      cast('alchemy-speedstone', { kind: 'none' });
      break;
    case 'advanced.boost':
      if (moveCast && held(s, 'elemental-energy-4') && !s.log.some((e) => e.type === 'boost')) out.push({ type: 'boost', cardId: held(s, 'elemental-energy-4')! });
      walk({ '5,2': 'S', '5,3': 'S', '5,4': 'E', '6,4': 'E' });
      break;
    case 'advanced.portal':
      walk({ '7,4': 'S' });
      break;
    case 'advanced.durations':
      cast('thaumaturgy-invisible', { kind: 'wizard', playerId: 'you' });
      break;
    case 'advanced.evade':
      respond('thaumaturgy-invisible', { kind: 'wizard', playerId: 'you' });
      break;
    case 'advanced.opponents':
      walk({ '4,7': 'E', '7,4': 'W' });
      break;
    case 'advanced.ambush':
      respond('thaumaturgy-full-shield');
      respond('conjuring-shield');
      break;
    case 'advanced.win':
      cast('elemental-fireball', { kind: 'wizard', playerId: 'morwen' });
      break;
  }
  return out;
}

/** Whatever the game needs next when the lesson asks for nothing in particular (or its action can't be done). */
function filler(r: TutorialRun, seed: number, ai = true): Action | null {
  const s = r.state;
  const pend = s.pending[0];
  if (pend?.playerId === 'you' && pend.kind === 'respond') return { type: 'respond', cardId: null };
  if (pend && pend.playerId !== 'you') return null;
  if (active(r.state) !== 'you' && !pend) return null;
  // the winning steps: let the AI find the way home or the kill
  // the AI stands in for a player finding their own way (walking into sight, home, to the kill)
  if (r.step!.complete.kind === 'winner' || pend || (ai && s.turn.phase === 'moveCast')) return chooseAction(s, 'you', { style: 'competitive', seed });
  if (s.turn.phase === 'moveCast') return { type: 'endMoveCast' };
  if (s.turn.phase === 'discardDraw') return { type: 'draw', count: maxDraw(s, me(s)) };
  return chooseAction(s, 'you', { style: 'competitive', seed });
}

/** The guide and the board agree: checked after everything the player does. */
function consistent(r: TutorialRun, where: string) {
  const st = r.step!;
  if (r.status !== 'playing') return;
  // the guide never asks for something already done
  if (st.complete.kind !== 'next' && !r.missed && !r.fallen) expect(checkMet(r.state, st.complete, r.lessonSeq), `${where}: ${st.id} already met`).toBe(false);
  // whatever it says is real text
  const say = r.fallen ? st.restart!.say : r.missed ? r.missedSay! : st.say;
  expect(TEXT[say], `${where}: ${say}`).toBeTypeOf('string');
  // a finished game is at the end
  if (r.state.winner) expect(st.end || r.missed || st.complete.kind === 'next', `${where}: won but on ${st.id}`).toBeTruthy();
  // scripted wizards never act while the guide talks (a read-only step); only the human acts then
  const talking = new Set(r.tutorial.steps.filter((x) => x.complete.kind === 'next').map((x) => x.id));
  const bad = r.trace.filter((e) => e.scripted && talking.has(e.step));
  expect(bad, `${where}: scripted while the guide talks`).toEqual([]);
}

/** Do what the guide asks (Next when it waits on the bubble) until the tutorial ends. */
function followGuide(r: TutorialRun, seed = 1, limit = 600) {
  for (let i = 0; i < limit && r.status === 'playing'; i++) {
    const st = r.step!;
    if (st.end) return r.next();
    if (r.fallen || r.missed || st.complete.kind === 'next') {
      r.next();
      consistent(r, `follow ${i} next`);
      continue;
    }
    const tries = [...intent(r), filler(r, seed + i)].filter((a): a is Action => !!a);
    let done = false;
    for (const a of tries) {
      try {
        r.act(a);
        done = true;
        break;
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
      }
    }
    if (!done) throw new Error(`stuck on ${st.id}: nothing to do (${JSON.stringify(r.state.pending[0] ?? r.state.turn)})`);
    consistent(r, `follow ${i}`);
  }
  expect(
    r.status,
    `ended on ${r.step!.id}: ${r.trace
      .slice(-12)
      .map((e) => `${e.step} ${e.who} ${e.what}`)
      .join(' | ')}`,
  ).toBe('done');
}

const start = (id: string) => new TutorialRun(TUTORIALS[id], names);
/** Play the human's action, failing the test if it is illegal. */
const act = (r: TutorialRun, a: Action, where = '') => {
  r.act(a);
  consistent(r, where || a.type);
};
const move = (r: TutorialRun, ...dirs: ('N' | 'S' | 'E' | 'W')[]) => dirs.forEach((dir) => act(r, { type: 'move', dir }));
const endTurn = (r: TutorialRun) => {
  act(r, { type: 'endMoveCast' });
  act(r, { type: 'draw', count: maxDraw(r.state, me(r.state)) });
};

describe('basic tutorial off script', () => {
  it('walking through the door while the guide still welcomes you: the move lesson is already done', () => {
    const r = start('basic');
    move(r, 'E', 'S', 'E');
    expect(r.step!.id).toBe('welcome');
    r.next();
    expect(r.step!.id).toBe('endPhase');
    followGuide(r);
  });

  it('ending the turn while the guide welcomes you: Grimbald waits, then the guide says the move was missed', () => {
    const r = start('basic');
    endTurn(r);
    expect(active(r.state)).toBe('grimbald');
    expect(r.trace.some((e) => e.scripted)).toBe(false);
    r.next();
    expect(r.step!.id).toBe('move');
    expect(r.missedSay).toBe('tutorial.basic.move.missed');
    expect(r.trace.some((e) => e.scripted)).toBe(false);
    r.next();
    // Grimbald plays on only now, and his Zot! is the counter lesson (or it is missed when he can't see you)
    expect(['counter']).toContain(r.step!.id);
    followGuide(r);
  });

  it('ending the turn before the door: a hint first, then the guide says so and Grimbald waits for Next', () => {
    const r = start('basic');
    r.next();
    move(r, 'E');
    expect(r.hint({ type: 'endMoveCast' })).toBe('tutorial.guard.endTurn');
    // the second try goes ahead
    expect(r.hint({ type: 'endMoveCast' })).toBeNull();
    endTurn(r);
    expect(r.step!.id).toBe('move');
    expect(r.missed).toBe(true);
    const before = r.state.seq;
    expect(r.scriptedTurn).toBe(false);
    expect(r.state.seq).toBe(before);
    r.next();
    expect(r.step!.id).toBe('counter');
    expect(r.trace.find((e) => e.scripted)?.step).toBe('counter');
    followGuide(r);
  });

  it("Grimbald can't see you for his Zot!: the counter lesson says so instead of waiting forever", () => {
    const r = start('basic');
    r.next();
    r.skip(); // move: still at home
    endTurn(r);
    expect(r.step!.id).toBe('counter');
    expect(r.missed).toBe(true);
    expect(r.missedSay).toBe('tutorial.basic.counter.noZot');
    followGuide(r);
  });

  it('passing on the Zot! is held once with a hint while you hold Shield', () => {
    const r = start('basic');
    r.next();
    move(r, 'E', 'S', 'E');
    endTurn(r);
    expect(r.step!.id).toBe('counter');
    expect(r.hint({ type: 'respond', cardId: null })).toBe('tutorial.guard.pass');
    expect(r.hint({ type: 'respond', cardId: null })).toBeNull();
    // other actions are never held
    expect(r.hint({ type: 'move', dir: 'N' })).toBeNull();
    act(r, { type: 'respond', cardId: null });
    expect(r.missedSay).toBe('tutorial.basic.counter.missed');
    followGuide(r);
  });

  it('Fireball at Grimbald early (before the attack lesson) counts when the lesson comes', () => {
    const r = start('basic');
    r.next();
    move(r, 'E', 'S', 'E');
    endTurn(r);
    act(r, { type: 'respond', cardId: held(r.state, 'conjuring-shield')!, target: { kind: 'spell', frameId: r.state.stack[0].id } });
    expect(r.step!.id).toBe('attack');
    // the treasure first, then the Fireball next turn
    move(r, 'S');
    act(r, { type: 'pickUp', treasureId: 't-grimbald-0' });
    expect(r.step!.id).toBe('attack');
    act(r, { type: 'draw', count: maxDraw(r.state, me(r.state)) });
    act(r, { type: 'cast', cardId: held(r.state, 'elemental-fireball')!, target: { kind: 'wizard', playerId: 'grimbald' } });
    // attack done, and the treasure is already carried: straight to energy
    expect(r.step!.id).toBe('energy');
    followGuide(r);
  });

  it('discarding the Fireball: the attack lesson is missed, not stuck', () => {
    const r = start('basic');
    r.next();
    move(r, 'E', 'S', 'E');
    endTurn(r);
    act(r, { type: 'respond', cardId: held(r.state, 'conjuring-shield')!, target: { kind: 'spell', frameId: r.state.stack[0].id } });
    move(r, 'S');
    act(r, { type: 'pickUp', treasureId: 't-grimbald-0' });
    act(r, { type: 'discard', cardIds: [held(r.state, 'elemental-fireball')!] });
    expect(r.step!.id).toBe('attack');
    expect(r.missedSay).toBe('tutorial.basic.attack.missed');
    followGuide(r);
  });

  it('Speedstone and the wall before their lessons: both count when the lessons come', () => {
    const r = start('basic');
    r.next();
    act(r, { type: 'cast', cardId: held(r.state, 'alchemy-speedstone')!, target: { kind: 'none' } });
    move(r, 'E', 'S', 'E');
    expect(r.step!.id).toBe('endPhase');
    endTurn(r);
    act(r, { type: 'respond', cardId: held(r.state, 'conjuring-shield')!, target: { kind: 'spell', frameId: r.state.stack[0].id } });
    act(r, { type: 'cast', cardId: held(r.state, 'elemental-fireball')!, target: { kind: 'wizard', playerId: 'grimbald' } });
    // the wall before its lesson
    act(r, { type: 'cast', cardId: held(r.state, 'cantrip-create-wall')!, target: { kind: 'edge', key: 'h:4,3' } });
    expect(r.step!.id).toBe('treasure');
    move(r, 'S');
    act(r, { type: 'pickUp', treasureId: 't-grimbald-0' });
    // the guide asks to end the turn first; energy (the wall) and items (the Speedstone) were done already: home
    expect(r.step!.id).toBe('endTurn');
    act(r, { type: 'draw', count: maxDraw(r.state, me(r.state)) });
    expect(r.step!.id).toBe('home');
    followGuide(r);
  });

  it('winning early jumps to the end', () => {
    const r = start('basic');
    r.next();
    r.skip();
    r.skip();
    r.skip();
    // carry the treasure home while the guide still talks about attacks
    r.state.players.find((p) => p.id === 'you')!.pos = { x: 4, y: 4 };
    act(r, { type: 'pickUp', treasureId: 't-grimbald-0' });
    expect(r.step!.id).not.toBe('next');
    r.state.players.find((p) => p.id === 'you')!.pos = { x: 2, y: 2 };
    act(r, { type: 'draw', count: 0 });
    for (let i = 0; i < 10 && active(r.state) !== 'you'; i++) r.next();
    act(r, { type: 'drop', treasure: true });
    expect(r.state.winner).toBe('you');
    expect(r.step!.id).toBe('next');
  });

  it('double presses: Next twice moves one step; Skip twice moves two (each press counts)', () => {
    const r = start('basic');
    r.next();
    r.next();
    expect(r.step!.id).toBe('move');
    r.skip();
    r.skip();
    expect(r.step!.id).toBe('counter');
  });
});

describe('advanced tutorial off script', () => {
  it('ending the turn before the portal: the guide says so; then it stays in step to the end', () => {
    const r = start('advanced');
    r.next();
    act(r, { type: 'boost', cardId: held(r.state, 'elemental-energy-4')! });
    move(r, 'S', 'S');
    expect(r.hint({ type: 'endMoveCast' })).toBe('tutorial.guard.endTurn');
    endTurn(r);
    expect(r.step!.id).toBe('boost');
    expect(r.missedSay).toBe('tutorial.advanced.boost.missed');
    expect(r.trace.some((e) => e.scripted)).toBe(false);
    followGuide(r);
  });

  it('through the portal before reading: the boost and portal lessons are done when you press Next', () => {
    const r = start('advanced');
    act(r, { type: 'boost', cardId: held(r.state, 'elemental-energy-4')! });
    move(r, 'S', 'S', 'E', 'E', 'S');
    r.next();
    expect(r.step!.id).toBe('durations');
    followGuide(r);
  });

  it('no Invisible for a whole round: the durations lesson is missed', () => {
    const r = start('advanced');
    r.next();
    act(r, { type: 'boost', cardId: held(r.state, 'elemental-energy-4')! });
    move(r, 'S', 'S', 'E', 'E', 'S');
    expect(r.step!.id).toBe('durations');
    r.hint({ type: 'endMoveCast' });
    endTurn(r);
    expect(r.missedSay).toBe('tutorial.advanced.durations.missed');
    followGuide(r);
  });

  it('dying in the ambush twice, then off script after the restart: the snapshot is the same each time', () => {
    const r = start('advanced');
    followUntil(r, 'ambush');
    const snap = JSON.stringify(r.state);
    const actions = r.actions.length;
    for (let i = 0; i < 2; i++) {
      expect(r.hint({ type: 'respond', cardId: null })).toBe('tutorial.guard.pass');
      act(r, { type: 'respond', cardId: null });
      while (!r.fallen && r.state.pending[0]?.playerId === 'you') act(r, { type: 'respond', cardId: null });
      expect(r.fallen).toBe(true);
      r.next();
      expect(JSON.stringify(r.state)).toBe(snap);
      expect(r.actions.length).toBe(actions);
      expect(r.fallen || r.missed).toBe(false);
    }
    // the hint shows again after a restart
    expect(r.hint({ type: 'respond', cardId: null })).toBe('tutorial.guard.pass');
    followGuide(r);
    expect(r.restarts).toBe(2);
  });
});

/** Follow the guide until a step begins. */
function followUntil(r: TutorialRun, id: string) {
  for (let i = 0; i < 200 && r.step!.id !== id; i++) {
    if (r.missed || r.step!.complete.kind === 'next') {
      r.next();
      continue;
    }
    const a = [...intent(r), filler(r, i, false)].find(Boolean)!;
    r.act(a);
  }
  expect(r.step!.id).toBe(id);
}

/** A small seeded PRNG for the fuzz. */
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => ((x = (x * 1103515245 + 12345) >>> 0) % 1_000_000) / 1_000_000;
}

/** `TUTORIAL_FUZZ=<n>` runs more seeds locally. */
const SEEDS = Number(process.env.TUTORIAL_FUZZ ?? 12);

describe('fuzz: random legal deviations, then follow the guide', () => {
  for (const id of ['basic', 'advanced'])
    for (let seed = 1; seed <= SEEDS; seed++)
      it(`${id} #${seed}`, () => {
        const rand = rng(seed * 7919);
        const r = start(id);
        let deviations = 0;
        for (let i = 0; i < 120 && r.status === 'playing' && !r.step!.end; i++) {
          const st = r.step!;
          if ((r.fallen || r.missed || st.complete.kind === 'next') && rand() < 0.7) {
            r.next();
            consistent(r, `#${i} next`);
            continue;
          }
          if (rand() < 0.35) {
            // off script: any legal action (never Skip)
            const legal = listActions(r.state, 'you');
            if (!legal.length) {
              if (r.missed || r.fallen || st.complete.kind === 'next') r.next();
              continue;
            }
            const a = legal[Math.floor(rand() * legal.length)].action;
            if (r.hint(a)) r.hint(a); // the guard shows once, then the second try goes ahead
            r.act(a);
            deviations++;
            consistent(r, `#${i} ${a.type}`);
            continue;
          }
          const a = [...intent(r), filler(r, seed + i)].find(Boolean);
          if (!a) {
            r.next();
            continue;
          }
          try {
            r.act(a);
          } catch (e) {
            if (!(e instanceof RuleError)) throw e;
          }
          consistent(r, `#${i} lesson ${a.type}`);
        }
        expect(deviations).toBeGreaterThan(0);
        followGuide(r, seed);
        if (id === 'basic') {
          // the log of actions still replays to the same game
          const { state, error } = replayMatch({ config: tutorialConfig(r.tutorial, names), actions: r.actions } as never);
          expect(error).toBeNull();
          expect(state.winner).toBe(r.state.winner);
        }
      });
});

// The Expansions: Bestial Forces lesson (wiz-war-pjh.1.12): summon, activate, move, attack, a relic and a Totem
// spirit, played as asked and with random legal deviations.
import { describe, expect, it } from 'vitest';
import tutorialText from '../../../data/locales/en.tutorial.json';
import { TUTORIALS, TutorialRun, listActions, maxDraw, replayMatch, tutorialConfig } from '../src/index.js';
import { P } from './helpers.js';

const TEXT = tutorialText as Record<string, string>;
const names = { you: 'Ada', grimbald: TEXT['tutorial.name.grimbald'] };
const start = () => new TutorialRun(TUTORIALS['bestial-forces'], names);
const handCard = (r: TutorialRun, defId: string) => {
  const id = P(r.state, 'you').hand.find((c) => r.state.cards[c].defId === defId);
  if (!id) throw new Error(`no ${defId} in hand`);
  return id;
};

function play(r: TutorialRun) {
  expect(r.step!.id).toBe('welcome');
  r.next();
  expect(r.step!.id).toBe('summon');
  r.act({ type: 'cast', cardId: handCard(r, 'mythology-summon-grendel'), target: { kind: 'square', pos: { x: 2, y: 1 } }, energyCardIds: [] });
  expect(r.step!.id).toBe('activate');
  const g = r.state.creatures![0];
  expect(g).toMatchObject({ kind: 'grendel', life: 8 });
  r.act({ type: 'activateCreature', creatureId: g.id });
  expect(r.step!.id).toBe('move');
  r.act({ type: 'creatureMove', creatureId: g.id, dir: 'E' });
  expect(r.step!.id).toBe('attack');
  const life = P(r.state, 'grimbald').life;
  r.act({ type: 'creatureAttack', creatureId: g.id, attack: 0, target: { kind: 'wizard', playerId: 'grimbald' } });
  expect(P(r.state, 'grimbald').life).toBe(life - 4);
  expect(r.step!.id).toBe('done');
  r.act({ type: 'endActivation' });
  expect(r.step!.id).toBe('relic');
  r.act({ type: 'cast', cardId: handCard(r, 'mythology-eye-of-horus'), target: { kind: 'none' } });
  expect(r.step!.id).toBe('spirit');
  r.act({ type: 'cast', cardId: handCard(r, 'totem-spirit-of-the-bear'), target: { kind: 'square', pos: { x: 3, y: 2 } }, energyCardIds: [] });
  expect(r.step!.id).toBe('next');
}

describe('Expansions: Bestial Forces lesson', () => {
  it('is a Bestial Forces match with nine lessons ending in a choice', () => {
    const t = TUTORIALS['bestial-forces'];
    expect(tutorialConfig(t, names).expansions).toEqual(['bestial-forces']);
    expect(t.steps.map((s) => s.id)).toEqual(['welcome', 'summon', 'activate', 'move', 'attack', 'done', 'relic', 'spirit', 'next']);
    for (const s of t.steps) for (const k of [s.title, s.say]) expect(TEXT[k], k).toBeTruthy();
  });

  it('plays every lesson in order and replays', () => {
    const r = start();
    play(r);
    expect(r.state.objects.some((o) => o.kind === 'spirit-of-the-bear')).toBe(true);
    expect(P(r.state, 'you').items.length).toBe(1);
    const { error } = replayMatch({ config: tutorialConfig(r.tutorial, names), actions: r.actions } as never);
    expect(error).toBeNull();
  });

  it('ending the turn early: each own-turn lesson is missed and the lesson still ends', () => {
    const r = start();
    r.next();
    r.act({ type: 'endMoveCast' });
    r.act({ type: 'draw', count: maxDraw(r.state, P(r.state, 'you')) });
    for (let i = 0; i < 20 && !r.step!.end; i++) {
      if (r.missed || r.step!.complete.kind === 'next') r.next();
      else if (listActions(r.state, 'you').some((a) => a.kind === 'draw')) r.act({ type: 'draw', count: maxDraw(r.state, P(r.state, 'you')) });
      else r.skip();
    }
    expect(r.step!.id).toBe('next');
  });

  for (let seed = 1; seed <= 8; seed++)
    it(`random legal deviations #${seed} reach the end`, () => {
      let x = seed * 7919;
      const rand = () => ((x = (x * 1103515245 + 12345) >>> 0) % 1_000_000) / 1_000_000;
      const r = start();
      for (let i = 0; i < 200 && !r.step!.end; i++) {
        if (r.missed || r.step!.complete.kind === 'next') {
          r.next();
          continue;
        }
        const legal = listActions(r.state, 'you');
        if (!legal.length) {
          r.skip();
          continue;
        }
        try {
          r.act(legal[Math.floor(rand() * legal.length)].action);
        } catch {
          r.skip();
        }
      }
      expect(r.step!.end).toBeTruthy();
    });
});

// The tutorial's focus (wiz-war-y5k) and the clicks of a lesson's card (wiz-war-3e3.4.2.11): the data in
// data/tutorial/*.json is valid on every step's board, the guide's lines that name board things have a focus for
// them, every label and click line has text, and the sub-steps lead each click and come back after a cancel.
import { describe, expect, it } from 'vitest';
import { CARD_DEFS, TUTORIALS, TutorialRun, type TutorialStep } from '@wizwar/engine';
import enTutorial from '../../../data/locales/en.tutorial.json';
import { registerMessages, setLocale } from '../src/i18n';
import { focusAnnouncement, focusLabel, focusProblems, focusSquares, IDLE_UI, subStep, type UiState } from '../src/tutorialFocus';

registerMessages(enTutorial as Record<string, string>);
setLocale('en');
const TEXT = enTutorial as Record<string, string>;

/** Each step of a tutorial with the state as it begins (the run skipped to it). */
function stepsWithState(id: string) {
  const tu = TUTORIALS[id];
  const names = Object.fromEntries(tu.players.map((p) => [p.id, p.id]));
  const run = new TutorialRun(tu, names, undefined);
  const out: { step: TutorialStep; run: TutorialRun }[] = [];
  for (let i = 0; i < tu.steps.length && run.step; i++) {
    out.push({ step: run.step, run });
    // validate now: the run moves on
    const s = run.step;
    expect(focusProblems(s.focus, run.state), `${id}/${s.id}`).toEqual([]);
    for (const f of s.focus ?? []) if (focusSquares(f, run.state)) expect(focusSquares(f, run.state)!.length, `${id}/${s.id} ${JSON.stringify(f)}`).toBeGreaterThan(0);
    run.skip();
  }
  return out;
}

describe('tutorial focus data', () => {
  for (const id of Object.keys(TUTORIALS)) {
    it(`${id}: every focus names something on that step's board, with a label in English`, () => {
      const steps = stepsWithState(id);
      expect(steps.length).toBe(TUTORIALS[id].steps.length);
      for (const s of TUTORIALS[id].steps)
        for (const f of s.focus ?? []) {
          const label = focusLabel(f, { grimbald: 'Grimbald', morwen: 'Morwen' }, 'you');
          expect(label, JSON.stringify(f)).not.toMatch(/tutorial\.focus|\{/);
        }
    });

    it(`${id}: every lesson that talks about a board thing focuses on it`, () => {
      const kinds: [RegExp, string[]][] = [
        [/\bdoors?\b/i, ['door']],
        [/\bportals?\b/i, ['portal']],
        [/\btreasure\b/i, ['treasure', 'home']],
        [/\bhome base\b/i, ['home']],
        [/\bline of sight\b|\bout of sight\b|face to face/i, ['los', 'wizard']],
        [/\bwall\b/i, ['wall', 'door']],
      ];
      for (const s of TUTORIALS[id].steps) {
        if (s.end || (s.complete.kind === 'next' && !s.highlight.length)) continue;
        const line = TEXT[s.say];
        for (const [re, want] of kinds)
          if (re.test(line))
            expect(
              (s.focus ?? []).some((f) => want.includes(f.kind)),
              `${id}/${s.id}: "${line}" mentions ${re} but has no ${want} focus`,
            ).toBe(true);
      }
    });

    it(`${id}: every lesson card exists, and counters are played in a respond prompt`, () => {
      for (const s of TUTORIALS[id].steps) {
        if (!s.play) continue;
        expect(CARD_DEFS[s.play.card], `${id}/${s.id}`).toBeTruthy();
        expect(JSON.stringify(s.complete) + JSON.stringify(s.highlight), `${id}/${s.id}`).toMatch(s.play.counter ? /counter|respond|roll|settled/ : /./);
      }
    });
  }

  it('announces what the step looks at', () => {
    const s = TUTORIALS.basic.steps.find((x) => x.id === 'move')!;
    expect(focusAnnouncement(s.focus, {}, 'you')).toBe('Look: the door.');
    const w = TUTORIALS.advanced.steps.find((x) => x.id === 'win')!;
    expect(focusAnnouncement(w.focus, { morwen: 'Morwen' }, 'you')).toBe("Look: Morwen and Morwen's life dial.");
  });
});

describe('the clicks of a lesson card', () => {
  const ui = (u: Partial<UiState>): UiState => ({ ...IDLE_UI, ...u });
  const attack = TUTORIALS.basic.steps.find((x) => x.id === 'attack')!;
  const counter = TUTORIALS.basic.steps.find((x) => x.id === 'counter')!;
  const items = TUTORIALS.basic.steps.find((x) => x.id === 'items')!;
  const boost = TUTORIALS.advanced.steps.find((x) => x.id === 'boost')!;

  it('Fireball: select it → aim → the target on the board → confirm, and back to the hand after a cancel', () => {
    expect(subStep(attack, ui({}))).toBeNull();
    expect(subStep(attack, ui({ selected: 'elemental-fireball', inspect: true }))?.id).toBe('aim');
    const target = subStep(attack, ui({ selected: 'elemental-fireball', targeting: true }));
    expect(target?.id).toBe('target');
    expect(target?.highlight).toEqual([{ kind: 'wizard', player: 'grimbald' }]);
    expect(subStep(attack, ui({ selected: 'elemental-fireball', targeting: true, confirm: true }))?.id).toBe('confirm');
    // cancelled: nothing selected, the step's own highlights (the card in hand) are back
    expect(subStep(attack, ui({}))).toBeNull();
    // another card picked up: put it back first
    expect(subStep(attack, ui({ selected: 'conjuring-shield', inspect: true }))?.id).toBe('putBack');
    expect(subStep(attack, ui({ selected: 'conjuring-shield', targeting: true }))?.id).toBe('putBack');
  });

  it('an item or a boost: select it → its action', () => {
    expect(subStep(items, ui({ selected: 'alchemy-speedstone', inspect: true }))).toMatchObject({ id: 'action', highlight: [{ kind: 'control', id: 'cardAction' }] });
    expect(subStep(boost, ui({ selected: 'elemental-energy-4', inspect: true }))).toMatchObject({ id: 'action', highlight: [{ kind: 'control', id: 'boostAction' }] });
  });

  it('energy first when the lesson asks for it', () => {
    const step = { ...attack, play: { ...attack.play!, energy: true } };
    expect(subStep(step, ui({ selected: 'elemental-fireball', inspect: true }))?.id).toBe('energy');
    expect(subStep(step, ui({ selected: 'elemental-fireball', inspect: true, energyChosen: true }))?.id).toBe('aim');
  });

  it('a counter: the card in the prompt → its target → confirm; another card goes back', () => {
    expect(subStep(counter, ui({}))).toBeNull();
    expect(subStep(counter, ui({ prompt: true }))).toBeNull();
    expect(subStep(counter, ui({ prompt: true, offered: ['conjuring-shield'] }))).toMatchObject({ id: 'counter', highlight: [{ kind: 'card', card: 'conjuring-shield' }] });
    expect(subStep(counter, ui({ prompt: true, counter: 'conjuring-shield', counterTargets: true }))?.id).toBe('counterTarget');
    expect(subStep(counter, ui({ prompt: true, counter: 'conjuring-shield', counterConfirm: true }))?.id).toBe('counterConfirm');
    expect(subStep(counter, ui({ prompt: true, counter: 'cantrip-dispel', counterConfirm: true }))?.id).toBe('counterBack');
  });

  it('every click line has English text', () => {
    for (const k of ['confirm', 'counter', 'counterBack', 'counterTarget', 'counterConfirm', 'putBack', 'target', 'energy', 'aim', 'boost', 'action'])
      expect(TEXT[`tutorial.sub.${k}`], k).toBeTruthy();
  });

  it('every lesson that plays a card through several clicks is led (the audit)', () => {
    // a lesson whose goal is casting, countering, boosting or playing an item names its card in `play`
    for (const tu of Object.values(TUTORIALS))
      for (const s of tu.steps) {
        const goal = JSON.stringify(s.complete);
        const needs = /"type":"(cast|counter|boost|roll)"|"kind":"hasItem"/.test(goal) && !/"player":"(grimbald|morwen)"/.test(goal.replace(/"player":"you"/g, ''));
        if (needs) expect(s.play, `${tu.id}/${s.id}`).toBeTruthy();
      }
  });
});

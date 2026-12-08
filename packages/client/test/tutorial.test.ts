// The tutorial's client pieces (TutorialGame.tsx): its text namespace loaded with its chunk, card names through the
// card helper, the per-locale voice lookup, lip sync, and where the guide sits.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TUTORIALS, TutorialRun } from '@wizwar/engine';
import enTutorial from '../../../data/locales/en.tutorial.json';
import { registerMessages, cardName, setLocale, t } from '../src/i18n';
import { talkSeconds } from '../src/tutorialVoice';
import { voiceLine } from '../src/audio/voiceLines';
import { stepParams } from '../src/TutorialGame';
import { guidePlacement } from '../src/tutorialLayout';

const TEXT = enTutorial as Record<string, string>;
const sayKeys = Object.values(TUTORIALS).flatMap((tu) => tu.steps.flatMap((s) => [s.title, s.say, s.missed?.say, s.restart?.say].filter((k): k is string => !!k)));

describe('tutorial text (en.tutorial.json, loaded with the tutorial chunk)', () => {
  it('is not in the first bundle: the tutorial chunk adds it, then t() finds it', () => {
    const src = (f: string) => readFileSync(join(__dirname, '../src', f), 'utf8');
    expect(src('i18n.ts')).not.toMatch(/import .*en\.tutorial\.json/);
    expect(src('TutorialGame.tsx')).toMatch(/registerMessages\(enTutorial\)/);
    setLocale('en');
    expect(t('tutorial.next')).toBe('Next');
    expect(t('tutorial.step', { n: 2, total: 10 })).toBe('Lesson 2 of 10');
  });

  it('fills every step of both tutorials, with plurals and card names in the language in use', () => {
    registerMessages(TEXT);
    for (const tag of ['en', 'pseudo', 'pseudo-rtl']) {
      setLocale(tag);
      for (const key of sayKeys) {
        const step = Object.values(TUTORIALS)
          .flatMap((tu) => tu.steps)
          .find((x) => [x.title, x.say, x.missed?.say, x.restart?.say].includes(key))!;
        const out = t(key, { first: 'Grimbald', second: 'Morwen', points: 2, ...stepParams(step, { grimbald: 'Grimbald', morwen: 'Morwen' }) });
        expect(out, `${tag} ${key}`).not.toMatch(/[{}]/);
        if (tag !== 'en') expect(out, key).toMatch(/^⟦/);
      }
      const counter = TUTORIALS.basic.steps.find((x) => x.id === 'counter')!;
      const shield = t(counter.say, stepParams(counter, { grimbald: 'G' }));
      expect(shield).toContain(cardName('conjuring-shield'));
      expect(t('tutorial.basic.move.say', { speed: 1 })).toMatch(/1 square\b|1 šqüáré/);
    }
    setLocale('en');
  });
});

describe('the guide voice (per locale, keyed by caption hash)', () => {
  it('voices the English captions shown, and never plays them under another language', () => {
    registerMessages(TEXT);
    setLocale('en');
    const step = TUTORIALS.basic.steps.find((x) => x.id === 'counter')!;
    const caption = t(step.say, stepParams(step, { you: 'Ada', grimbald: 'Grimbald' }));
    expect(caption).toContain('play Shield on his spell');
    const line = voiceLine('en', step.say, caption);
    expect(line, 'the recorded counter line matches its caption').not.toBeNull();
    // the same key under another language or a pseudo-locale: captions only
    for (const tag of ['fr', 'de', 'pseudo', 'pseudo-rtl']) expect(voiceLine(tag, step.say, caption)).toBeNull();
    setLocale('pseudo');
    expect(voiceLine('pseudo', step.say, t(step.say, stepParams(step, { grimbald: 'Grimbald' })))).toBeNull();
    setLocale('en');
    // a reworded caption no longer matches its recording
    expect(voiceLine('en', step.say, `${caption} Now!`)).toBeNull();
    expect(talkSeconds('one')).toBe(2);
    expect(talkSeconds('word '.repeat(100))).toBe(8);
  });
});

describe('where the guide sits', () => {
  const size = { w: 500, h: 200 };
  it('stays in its corner unless it would cover a highlight or a pop-up', () => {
    expect(guidePlacement(size, 16, 200, 1280, 800, false, [])).toBe('home');
    const lowStart = { x: 100, y: 450, w: 50, h: 50 };
    expect(guidePlacement(size, 16, 200, 1280, 800, false, [lowStart])).toBe('flip');
    expect(guidePlacement(size, 16, 200, 1280, 800, false, [{ x: 0, y: 450, w: 1280, h: 50 }])).toBe('top');
    expect(
      guidePlacement(
        size,
        16,
        200,
        1280,
        800,
        false,
        [
          { x: 0, y: 450, w: 1280, h: 50 },
          { x: 100, y: 50, w: 20, h: 20 },
        ],
        40,
      ),
    ).toBe('top-flip');
    // nowhere free: the place covering least
    expect(
      guidePlacement(size, 16, 200, 1280, 800, false, [
        { x: 0, y: 0, w: 1280, h: 800 },
        { x: 20, y: 450, w: 10, h: 10 },
      ]),
    ).toBe('flip');
    // right to left its corner is on the right
    expect(guidePlacement(size, 16, 200, 1280, 800, true, [lowStart])).toBe('home');
  });

  it('never trades a click for what the step only talks about (wiz-war-830.7.5.18)', () => {
    // a phone: the guide spans the width; your wizard (the click) low, a large lit play area at the top
    const phone = { w: 382, h: 246 };
    const wizard = { x: 85, y: 512, w: 77, h: 77 };
    const area = { x: 28, y: 62, w: 336, h: 63 };
    expect(guidePlacement(phone, 4, 205, 390, 844, true, [wizard], 8, [area])).toBe('top');
    // with nothing to click, it keeps off what's lit
    expect(guidePlacement(phone, 4, 205, 390, 844, false, [], 8, [{ x: 0, y: 450, w: 390, h: 50 }])).toBe('top');
  });

  it("doesn't go back to a place it left while another is clear (wiz-war-rdq)", () => {
    const size = { w: 720, h: 152 };
    expect(guidePlacement(size, 16, 200, 1280, 800, false, [], 8, [], ['home'])).toBe('flip');
    expect(guidePlacement(size, 16, 200, 1280, 800, false, [{ x: 1000, y: 500, w: 10, h: 10 }], 8, [], ['home'])).toBe('top');
    // when it's the only clear place, it goes back
    expect(
      guidePlacement(
        size,
        16,
        200,
        1280,
        800,
        false,
        [
          { x: 0, y: 20, w: 1280, h: 10 },
          { x: 1000, y: 500, w: 10, h: 10 },
        ],
        8,
        [],
        ['home'],
      ),
    ).toBe('home');
  });
});

describe('the paced run the UI drives', () => {
  it('lets the UI play scripted wizards one action at a time', () => {
    const r = new TutorialRun(TUTORIALS.basic, { you: 'Ada', grimbald: 'Grimbald' }, undefined, { paced: true });
    r.next();
    for (const dir of ['E', 'S', 'E'] as const) r.act({ type: 'move', dir });
    r.act({ type: 'endMoveCast' });
    r.act({ type: 'draw', count: 2 });
    let ticks = 0;
    while (r.scriptedTurn && ticks < 100) {
      r.tick();
      ticks++;
    }
    expect(ticks).toBeGreaterThan(1);
    expect(r.step!.id).toBe('counter');
    expect(r.state.pending[0]).toMatchObject({ kind: 'respond', playerId: 'you' });
  });
});

describe('folding the bubble', () => {
  it('knows when every place covers something', async () => {
    const { guideFits } = await import('../src/tutorialLayout');
    const size = { w: 500, h: 200 };
    expect(guideFits(size, 16, 200, 1280, 800, false, [])).toBe(true);
    expect(guideFits(size, 16, 200, 1280, 800, false, [{ x: 20, y: 450, w: 10, h: 10 }])).toBe(true);
    expect(guideFits(size, 16, 200, 1280, 800, false, [{ x: 0, y: 0, w: 1280, h: 800 }])).toBe(false);
  });
});

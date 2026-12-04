// The tutorial's client pieces (TutorialGame.tsx): its text namespace loaded with its chunk, card names through the
// card helper, the per-locale voice lookup, lip sync, and where the guide sits.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cardParams, TUTORIALS, TutorialRun } from '@wizwar/engine';
import enTutorial from '../../../data/locales/en.tutorial.json';
import { registerMessages, cardName, setLocale, t } from '../src/i18n';
import { parseLipSync, spokenText, talkSeconds, visemeAt, voiceId, voiceLineFor } from '../src/tutorialVoice';
import { guidePlacement } from '../src/tutorialLayout';

const TEXT = enTutorial as Record<string, string>;
const sayKeys = Object.values(TUTORIALS).flatMap((tu) => tu.steps.flatMap((s) => [s.title, s.say, s.missed?.say, s.restart?.say].filter((k): k is string => !!k)));

describe('tutorial text (en.tutorial.json, loaded with the tutorial chunk)', () => {
  it('is not in the first bundle, and t() finds it once the namespace is added', () => {
    setLocale('en');
    expect(t('tutorial.next')).toBe('tutorial.next');
    registerMessages(TEXT);
    expect(t('tutorial.next')).toBe('Next');
    expect(t('tutorial.step', { n: 2, total: 10 })).toBe('Lesson 2 of 10');
  });

  it('fills every step of both tutorials, with plurals and card names in the language in use', () => {
    registerMessages(TEXT);
    for (const tag of ['en', 'pseudo', 'pseudo-rtl']) {
      setLocale(tag);
      for (const key of sayKeys) {
        const out = t(key, { opponent: 'Grimbald', first: 'Grimbald', second: 'Morwen', speed: 3, energy: 4, points: 2, ...cardParams(TEXT[key], cardName) });
        expect(out, `${tag} ${key}`).not.toMatch(/[{}]/);
        if (tag !== 'en') expect(out, key).toMatch(/^⟦/);
      }
      const shield = t('tutorial.basic.counter.say', { opponent: 'G', ...cardParams(TEXT['tutorial.basic.counter.say'], cardName) });
      expect(shield).toContain(cardName('conjuring-shield'));
      expect(t('tutorial.basic.move.say', { speed: 1 })).toMatch(/1 square\b|1 šqüáré/);
    }
    setLocale('en');
  });
});

describe('the guide voice (per locale, keyed by text hash)', () => {
  const text = 'Welcome,  apprentice!';
  const hash = createHash('sha256').update(spokenText(text)).digest('hex').slice(0, 10);
  const id = `tutorial.basic.welcome.say-${hash}`;
  const files = [`assets/audio/voice/guide/en/${id}.lipsync.json`];

  it('hashes the text shown like tools/audio/voice-lines.mjs', async () => {
    expect(await voiceId('tutorial.basic.welcome.say', text)).toBe(id);
  });

  it('plays a line only in its own locale and only when its hash matches the text', async () => {
    expect(voiceLineFor(files, 'en', id)).toBe(`assets/audio/voice/guide/en/${id}`);
    // never English audio under another language
    expect(voiceLineFor(files, 'fr', id)).toBeNull();
    expect(voiceLineFor(files, 'pseudo', id)).toBeNull();
    expect(voiceLineFor(files, 'pseudo-rtl', id)).toBeNull();
    // the line was reworded since it was voiced
    expect(voiceLineFor(files, 'en', await voiceId('tutorial.basic.welcome.say', 'Welcome, wizard!'))).toBeNull();
    expect(voiceLineFor(files, 'en', null)).toBeNull();
    expect(voiceLineFor([], 'en', id)).toBeNull();
  });

  it('holds each mouth shape to the next keyframe, rest outside the line', () => {
    const ls = parseLipSync({ duration: 1, visemes: [{ t: 0.5, v: 'O' }, { t: 0, v: 'A' }, { t: 0.2, v: 'bogus' }] })!;
    expect(visemeAt(ls, 0.1)).toBe('A');
    expect(visemeAt(ls, 0.6)).toBe('O');
    expect(visemeAt(ls, 2)).toBe('rest');
    expect(visemeAt(ls, null)).toBe('rest');
    expect(parseLipSync('<!doctype html>')).toBeNull();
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
    expect(guidePlacement(size, 16, 200, 1280, 800, false, [{ x: 0, y: 450, w: 1280, h: 50 }, { x: 100, y: 50, w: 20, h: 20 }], 40)).toBe('top-flip');
    // nowhere free: the place covering least
    expect(guidePlacement(size, 16, 200, 1280, 800, false, [{ x: 0, y: 0, w: 1280, h: 800 }, { x: 20, y: 450, w: 10, h: 10 }])).toBe('flip');
    // right to left its corner is on the right
    expect(guidePlacement(size, 16, 200, 1280, 800, true, [lowStart])).toBe('home');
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
    while (r.scriptedTurn && ticks < 100) (r.tick(), ticks++);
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

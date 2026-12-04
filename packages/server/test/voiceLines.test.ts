import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs tool module without types
import * as v from '../../../tools/audio/voice-lines.mjs';

const root = join(__dirname, '../../..');
const json = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));

describe('tutorial voice lines (tools/audio/voice-lines.mjs)', () => {
  const strings = json('data/locales/en.tutorial.json');
  const tutorials = ['basic', 'advanced'].map((id) => ({ id, json: json(`data/tutorial/${id}.json`) }));
  const cards = Object.fromEntries(readdirSync(join(root, 'data/cards/schools')).flatMap((f) => json(`data/cards/schools/${f}`).map((c: { id: string; name: string }) => [c.id, c.name])));
  const lines = v.tutorialLines(tutorials, strings, cards);

  it('voices every say line of both tutorials, with params filled in', () => {
    const keys = new Set(lines.map((l: { key: string }) => l.key));
    const says = Object.keys(strings).filter((k) => /^tutorial\.(basic|advanced)\..*\.(say|missed|fallen|noZot|noAttack)$/.test(k));
    expect([...keys].sort()).toEqual(says.sort());
    for (const l of lines) expect(l.text).not.toMatch(/[{}]/);
    expect(lines.find((l: { key: string }) => l.key === 'tutorial.basic.welcome.say').text).toContain('Grimbald');
  });

  it('keys each file by text key and text hash', () => {
    const l = lines[0];
    expect(l.id).toBe(`${l.key}-${v.textHash(l.spoken)}`);
    expect(v.textHash(`${l.spoken}!`)).not.toBe(l.hash);
  });

  it('reads card names without their own punctuation, captions unchanged', () => {
    const names = ['Zot!', 'Ka-Bong!', 'Yoink!', 'Anti-Anti', "Fool's Gold", 'Shield'];
    expect(v.spokenText('Grimbald is casting Zot! at you.', names)).toBe('Grimbald is casting Zot at you.');
    expect(v.spokenText('Ouch! That Zot! hit you.', names)).toBe('Ouch! That Zot hit you.');
    expect(v.spokenText('Cast Ka-Bong! now, then Yoink! Next.', names)).toBe('Cast Ka Bong now, then Yoink. Next.');
    expect(v.spokenText('Anti-Anti, not Anti-Antimony? Wiz-War!', names)).toBe('Anti Anti, not Anti-Antimony? Wiz-War!');
    expect(v.spokenText("Fool's Gold glitters.", names)).toBe("Fool's Gold glitters.");
    const counter = lines.find((l: { key: string }) => l.key === 'tutorial.basic.counter.say');
    expect(counter.text).toContain('Zot!');
    expect(counter.spoken).not.toContain('Zot!');
    expect(counter.hash).toBe(v.textHash(counter.spoken));
  });

  it('maps locales to Chatterbox languages', () => {
    expect(v.chatterboxLanguage('en')).toBe('en');
    expect(v.chatterboxLanguage('pt-BR')).toBe('pt');
    expect(v.chatterboxLanguage('nb')).toBe('no');
    expect(v.chatterboxLanguage('pseudo')).toBeNull();
    expect(v.chatterboxLanguage('pseudo-rtl')).toBeNull();
    expect(v.chatterboxLanguage('cy')).toBeNull();
  });

  it('formats ICU plurals', () => {
    const m = '{n, plural, one {# square} other {# squares}} for {who}';
    expect(v.formatIcu(m, { n: 1, who: 'you' })).toBe('1 square for you');
    expect(v.formatIcu(m, { n: 3, who: 'you' })).toBe('3 squares for you');
  });

  it('maps words to the guide mouth shapes', () => {
    expect(v.wordVisemes('Boom!')).toEqual(['MBP', 'O', 'MBP']);
    expect(v.wordVisemes('psst')).toEqual(['MBP']);
    expect(v.wordVisemes('th')).toEqual(['E']);
    const keys = v.visemesFromWords(
      [
        { word: 'Hello', start: 0.1, end: 0.4 },
        { word: 'apprentice', start: 0.9, end: 1.5 },
      ],
      1.7,
    );
    expect(keys[0]).toEqual({ t: 0, v: 'rest' });
    expect(keys.at(-1).v).toBe('rest');
    expect(keys.some((k: { t: number; v: string }) => k.v === 'rest' && k.t > 0.39 && k.t < 0.9)).toBe(true);
    for (const k of keys) expect(v.VISEMES).toContain(k.v);
    for (let i = 1; i < keys.length; i++) expect(keys[i].t).toBeGreaterThanOrEqual(keys[i - 1].t);
  });

  it('falls back to the amplitude envelope and trims silence', () => {
    const sr = 1000;
    const s = new Float32Array(2000);
    for (let i = 500; i < 1500; i++) s[i] = 0.5 * Math.sin(i);
    const keys = v.visemesFromEnvelope(s, sr);
    expect(keys[0].v).toBe('rest');
    expect(keys.some((k: { v: string }) => k.v === 'A')).toBe(true);
    expect(keys.at(-1).v).toBe('rest');
    const [a, b] = v.speechBounds(s, sr);
    expect(a).toBeCloseTo(0.45, 2);
    expect(b).toBeCloseTo(1.649, 2);
  });
});

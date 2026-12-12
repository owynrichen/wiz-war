import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { captionHash, visemeAt, voiceLine, type VoiceLineTable } from '../src/audio/voiceLines';
import table from '../../../data/audio/voice-lines.json';
// @ts-expect-error plain .mjs tool module without types
import * as tool from '../../../tools/audio/voice-lines.mjs';

const root = join(__dirname, '../../..');
const json = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));

const entry = { hash: 'abc', captionHash: captionHash('Hello, apprentice!'), duration: 1, files: { webm: 'a.webm' }, lipsync: 'a.json' };
const T: VoiceLineTable = { lines: { en: { guide: { 'tutorial.x.say': entry } } } };

describe('voice line lookup (wiz-war-nzy.4)', () => {
  it('finds a line by locale, guide and key when the caption matches', () => {
    expect(voiceLine('en', 'tutorial.x.say', 'Hello, apprentice!', 'guide', T)).toBe(entry);
  });

  it('returns nothing for a stale caption, a missing key, guide or locale, and never falls back to English', () => {
    expect(voiceLine('en', 'tutorial.x.say', 'Hello, apprentice! (edited)', 'guide', T)).toBeNull();
    expect(voiceLine('en', 'tutorial.y.say', 'Hello, apprentice!', 'guide', T)).toBeNull();
    expect(voiceLine('en', 'tutorial.x.say', 'Hello, apprentice!', 'other', T)).toBeNull();
    expect(voiceLine('fr', 'tutorial.x.say', 'Hello, apprentice!', 'guide', T)).toBeNull();
    expect(voiceLine('pseudo', 'tutorial.x.say', 'Hello, apprentice!', 'guide', T)).toBeNull();
  });

  it('hashes captions the same way as the generator', () => {
    for (const s of ['', 'Zot!', 'Ouch! That Zot! hit you.', 'naïve ünïcödé 🧙']) expect(captionHash(s)).toBe(tool.captionHash(s));
  });

  it('has a current English recording for every spoken tutorial line', () => {
    const strings = json('data/locales/en.tutorial.json');
    const tutorials = ['basic', 'advanced', 'malefic-curses', 'bestial-forces'].map((id) => ({ id, json: json(`data/tutorial/${id}.json`) }));
    const cardFiles = (dir: string) => readdirSync(join(root, dir)).flatMap((f) => json(`${dir}/${f}`).map((c: { id: string; name: string }) => [c.id, c.name]));
    const cards = Object.fromEntries([...cardFiles('data/cards/schools'), ...cardFiles('data/cards/expansions')]);
    // lines waiting for Owyn's approval (data/audio/voice-pending.json) show captions only until imported
    const pending = json('data/audio/voice-pending.json').lines.en.guide as Record<string, { captionHash: string }>;
    const all = tool.tutorialLines(tutorials, strings, cards) as { key: string; text: string; hash: string }[];
    for (const l of all.filter((x) => pending[x.key])) expect(pending[l.key].captionHash, l.key).toBe(captionHash(l.text));
    const lines = all.filter((l) => !pending[l.key]);
    const en = (table as unknown as VoiceLineTable).lines.en.guide;
    // the main menu tour's lines are imported separately (voice-gen --set menu-tour) once approved
    expect(
      Object.keys(en)
        .filter((k) => !k.startsWith('tutorial.menuTour.'))
        .sort(),
    ).toEqual(lines.map((l) => l.key).sort());
    for (const l of lines) {
      const v = voiceLine('en', l.key, l.text);
      expect(v, l.key).not.toBeNull();
      expect(v!.hash).toBe(l.hash);
    }
  });

  it('picks the mouth shape at a time', () => {
    const keys = [
      { t: 0, v: 'rest' as const },
      { t: 0.1, v: 'A' as const },
      { t: 0.3, v: 'MBP' as const },
      { t: 0.5, v: 'rest' as const },
    ];
    expect(visemeAt(keys, null)).toBe('rest');
    expect(visemeAt(keys, 0.05)).toBe('rest');
    expect(visemeAt(keys, 0.1)).toBe('A');
    expect(visemeAt(keys, 0.29)).toBe('A');
    expect(visemeAt(keys, 0.4)).toBe('MBP');
    expect(visemeAt(keys, 9)).toBe('rest');
    expect(visemeAt([], 1)).toBe('rest');
  });
});

describe('voice lines per guide (wiz-war-3e3.4.2.9.2)', () => {
  const real = table as unknown as VoiceLineTable;
  it('keeps each tutor’s lines apart: the same key resolves to its own guide’s file', () => {
    const sage = real.lines.en.guide;
    const moon = real.lines.en['guide-moon'];
    expect(Object.keys(moon).sort()).toEqual(Object.keys(sage).sort());
    for (const [key, e] of Object.entries(moon)) {
      expect(e.files.webm).toMatch(/^assets\/audio\/voice\/en\/guide-moon\//);
      expect(sage[key].files.webm).toMatch(/^assets\/audio\/voice\/en\/guide\//);
    }
  });
});

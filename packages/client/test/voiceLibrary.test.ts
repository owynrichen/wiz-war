import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { captionHash, visemeAt, type VoiceLineTable } from '../src/audio/voiceLines';
import { findEntry, libraryEntries } from '../src/libraryData';
import { captionIn, groupRows, spokenKeys, voicedCount, voiceGuides, voiceLocales, voiceRows, wordAt, type VoiceTable } from '../src/voiceLibrary';
// @ts-expect-error plain .mjs tool module without types
import * as tool from '../../../tools/audio/voice-lines.mjs';

const root = join(__dirname, '../../..');
const json = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));

describe('Library: Tutorial voice (wiz-war-nzy.11)', () => {
  it('lists every spoken line, captioned as the voice generator saw it', () => {
    const strings = json('data/locales/en.tutorial.json');
    const tutorials = ['basic', 'advanced', 'malefic-curses', 'bestial-forces'].map((id) => ({ id, json: json(`data/tutorial/${id}.json`) }));
    const cardsIn = (d: string) => readdirSync(join(root, d)).flatMap((f) => json(`${d}/${f}`).map((c: { id: string; name: string }) => [c.id, c.name]));
    const cards = Object.fromEntries([...cardsIn('data/cards/schools'), ...cardsIn('data/cards/expansions')]);
    const lines = tool.tutorialLines(tutorials, strings, cards) as { key: string; text: string }[];
    const keys = spokenKeys();
    expect(keys.map((k) => k.key).sort()).toEqual(lines.map((l) => l.key).sort());
    for (const k of keys) expect(captionIn('en', k.key, k.params), k.key).toBe(lines.find((l) => l.key === k.key)!.text);
  });

  it('groups by tutorial and lesson, in script order, each English line voiced with its duration', () => {
    const rows = voiceRows('en');
    const groups = groupRows(rows);
    expect(groups.map((g) => g.tutorial)).toEqual(['basic', 'advanced', 'malefic-curses', 'bestial-forces']);
    expect(groups[0].lessons[0]).toMatchObject({ lesson: 'welcome', title: 'tutorial.basic.welcome.title' });
    const counter = groups[0].lessons.find((l) => l.lesson === 'counter')!;
    expect(counter.rows.map((r) => r.kind)).toEqual(['say', 'missed', 'missed']);
    const ambush = groups[1].lessons.find((l) => l.lesson === 'ambush')!;
    expect(ambush.rows.map((r) => r.kind)).toEqual(['say', 'fallen', 'missed']);
    // lines waiting for approval (data/audio/voice-pending.json) are captions only until imported
    const pending = json('data/audio/voice-pending.json').lines.en.guide as Record<string, unknown>;
    const voiced = rows.filter((r) => !pending[r.key]);
    expect(voicedCount(rows)).toBe(voiced.length);
    for (const r of voiced) expect(r.entry!.duration).toBeGreaterThan(0);
  });

  it('filters by locale and guide: no voice means captions only, never English audio', () => {
    for (const r of voiceRows('pseudo')) expect(r).toMatchObject({ status: 'unvoiced', entry: null });
    for (const r of voiceRows('en', 'tutor-2')) expect(r.status).toBe('unvoiced');
    expect(voiceLocales(['en', 'pseudo'])).toEqual(['en', 'pseudo']);
    expect(voiceLocales(['pseudo'], { lines: { en: {}, de: {} } })).toEqual(['pseudo', 'en', 'de']);
    const table: VoiceTable = { guides: { guide: {} as never }, lines: { en: { 'tutor-2': {} } } };
    expect(voiceGuides(table)).toEqual(['guide', 'tutor-2']);
  });

  it('marks a recording of an older caption as stale', () => {
    const k = spokenKeys()[0];
    const table: VoiceLineTable = { lines: { en: { guide: { [k.key]: { hash: 'x', captionHash: captionHash('older words'), duration: 1, files: {}, lipsync: 'x' } } } } };
    expect(voiceRows('en', 'guide', table)[0]).toMatchObject({ status: 'stale', entry: null });
  });

  it('times the mouth and the spoken word from the viseme keyframes', () => {
    const keys = [
      { t: 0, v: 'rest' as const },
      { t: 0.2, v: 'A' as const },
      { t: 0.5, v: 'MBP' as const },
      { t: 1.0, v: 'O' as const },
      { t: 1.2, v: 'rest' as const },
    ];
    expect([0.1, 0.3, 0.6, 1.1, 1.3].map((t) => visemeAt(keys, t))).toEqual(['rest', 'A', 'MBP', 'O', 'rest']);
    const caption = 'Hello there wizard';
    expect(wordAt(caption, keys, 0.1)).toBe(-1);
    expect(wordAt(caption, keys, 0.21)).toBe(0);
    expect(wordAt(caption, keys, 0.7)).toBe(1);
    expect(wordAt(caption, keys, 1.19)).toBe(2);
    expect(wordAt(caption, keys, 1.2)).toBe(-1);
    expect(wordAt(caption, keys, null)).toBe(-1);
    expect(wordAt(caption, [], 0.5)).toBe(-1);
  });

  it('is a Library section with each line and its recordings', () => {
    const voice = libraryEntries().filter((e) => e.section === 'voice');
    expect(voice).toHaveLength(spokenKeys().length);
    const e = findEntry('voice', 'tutorial.basic.welcome.say')!;
    expect(e.name).toContain('Grimbald');
    expect(e.group).toBe('Basic tutorial · Welcome');
    // every tutor's recording of the line: the Star sage and the Moon aunt (wiz-war-3e3.4.2.9.2)
    expect(e.art.map((a) => a.id)).toEqual(['voice-en-guide-tutorial.basic.welcome.say', 'voice-en-guide-moon-tutorial.basic.welcome.say']);
  });
});

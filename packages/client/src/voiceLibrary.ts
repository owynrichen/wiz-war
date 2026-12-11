// The Library's Tutorial voice section (wiz-war-nzy.11): every spoken tutorial line, grouped by tutorial and lesson,
// with its caption in a locale and whether that locale and guide have a current recording. Pure data and timing
// helpers, so tests can check the list, the filters and the lip-sync timing. Loaded with the Library chunk only.
import { playableCards, stepMissed, TUTORIALS } from '@wizwar/engine';
import enTutorial from '../../../data/locales/en.tutorial.json';
import voiceData from '../../../data/audio/voice-lines.json';
import { cardName, format, hasKey, lang, registerMessages, t } from './i18n';
import { DEFAULT_GUIDE, voiceLine, type VisemeKey, type VoiceLineEntry, type VoiceLineTable } from './audio/voiceLines';

registerMessages(enTutorial as Record<string, string>);

export interface GuideCredits {
  voice: string;
  ref: string;
  settings: Record<string, number>;
  source: string;
  licence: string;
  reference?: { reader: string; work: string; chapter: string; start: number; end: number; licence: string; url: string };
}
export type VoiceTable = VoiceLineTable & { guides: Record<string, GuideCredits> };
export const VOICE_TABLE = voiceData as unknown as VoiceTable;

/** voiced: a current recording; stale: recorded for an older caption; unvoiced: none for this locale and guide */
export type VoiceStatus = 'voiced' | 'stale' | 'unvoiced';

export interface VoiceRow {
  /** the text key (data/locales/<code>.tutorial.json), also the Library entry id */
  key: string;
  tutorial: string;
  /** the step (lesson) id */
  lesson: string;
  /** locale keys of the tutorial and lesson titles */
  tutorialTitle: string;
  lessonTitle: string;
  /** say, missed or fallen */
  kind: string;
  params: Record<string, string | number>;
  caption: string;
  status: VoiceStatus;
  entry: VoiceLineEntry | null;
}

export interface SpokenKey {
  key: string;
  tutorial: string;
  lesson: string;
  tutorialTitle: string;
  lessonTitle: string;
  kind: string;
  params: Record<string, string | number>;
}

/** Every spoken line in the tutorial scripts, in script order: each step's say, then its restart and missed lines. */
export function spokenKeys(): SpokenKey[] {
  const out: SpokenKey[] = [];
  for (const tut of Object.values(TUTORIALS))
    for (const s of tut.steps)
      for (const [key, kind] of [[s.say, 'say'], [s.restart?.say, 'fallen'], ...stepMissed(s).map((m) => [m.say, 'missed'])] as [string | undefined, string][]) {
        if (!key || out.some((o) => o.key === key)) continue;
        out.push({ key, tutorial: tut.id, lesson: s.id, tutorialTitle: tut.title, lessonTitle: s.title, kind, params: s.params ?? {} });
      }
  return out;
}

const EN = enTutorial as Record<string, string>;
// built on use: the expansion cards register when their chunk loads (wiz-war-pjh.5), after this module
const cardNames = () => new Map(playableCards().map((c) => [c.id, c.name]));

/**
 * A line's caption in `locale`, filled in as the tutorial does (wizard ids through tutorial.name.<id>, card ids by
 * name). The active language goes through t(); English is formatted from its own strings so it can be shown (and
 * matched to its recording) whatever the interface language. Other locales have no tutorial text yet.
 */
export function captionIn(locale: string, key: string, params: Record<string, string | number>): string {
  const own = locale === lang() || locale !== 'en';
  const name = (v: string | number) => {
    const k = `tutorial.name.${v}`;
    if (own ? hasKey(k) : EN[k] !== undefined) return own ? t(k) : EN[k];
    // card names through the card helper in the language shown (the tutorial does the same: TutorialGame stepParams)
    const cards = cardNames();
    if (cards.has(String(v))) return own ? cardName(String(v)) : cards.get(String(v))!;
    return v;
  };
  const filled = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'number' ? v : name(v)]));
  return (own ? t(key, filled) : format(EN[key] ?? key, filled, 'en')).replace(/\s+/g, ' ').trim();
}

/** The rows for a locale and guide. */
export function voiceRows(locale: string, guide = DEFAULT_GUIDE, table: VoiceLineTable = VOICE_TABLE): VoiceRow[] {
  return spokenKeys().map((k) => {
    const caption = captionIn(locale, k.key, k.params);
    const entry = voiceLine(locale, k.key, caption, guide, table);
    const status: VoiceStatus = entry ? 'voiced' : table.lines[locale]?.[guide]?.[k.key] ? 'stale' : 'unvoiced';
    return { ...k, caption, status, entry };
  });
}

/** Rows grouped by tutorial, then lesson, in script order. */
export function groupRows(rows: VoiceRow[]): { tutorial: string; title: string; lessons: { lesson: string; title: string; rows: VoiceRow[] }[] }[] {
  const out: ReturnType<typeof groupRows> = [];
  for (const r of rows) {
    let g = out.find((x) => x.tutorial === r.tutorial);
    if (!g) out.push((g = { tutorial: r.tutorial, title: r.tutorialTitle, lessons: [] }));
    let l = g.lessons.find((x) => x.lesson === r.lesson);
    if (!l) g.lessons.push((l = { lesson: r.lesson, title: r.lessonTitle, rows: [] }));
    l.rows.push(r);
  }
  return out;
}

/** Guides that have credits or recordings (a second tutor is planned, wiz-war-3e3.4.2.9). */
export function voiceGuides(table: VoiceTable = VOICE_TABLE): string[] {
  const ids = new Set([DEFAULT_GUIDE, ...Object.keys(table.guides ?? {})]);
  for (const byGuide of Object.values(table.lines)) for (const g of Object.keys(byGuide)) ids.add(g);
  return [...ids];
}

/** Locales to browse: the interface's languages, then any other locale with recordings. */
export function voiceLocales(uiTags: string[], table: VoiceLineTable = VOICE_TABLE): string[] {
  return [...new Set([...uiTags, ...Object.keys(table.lines)])];
}

/** How many lines a locale and guide have voiced (current recordings). */
export const voicedCount = (rows: VoiceRow[]) => rows.filter((r) => r.status === 'voiced').length;

/**
 * The caption word being spoken at `t` seconds, or -1 (before or after the speech): an estimate that spreads the
 * words over the span from the first mouth shape to the last rest, by their length in characters.
 */
export function wordAt(caption: string, keys: readonly VisemeKey[], t: number | null): number {
  if (t === null || !keys.length) return -1;
  const first = keys.find((k) => k.v !== 'rest');
  const end = keys[keys.length - 1].t;
  if (!first || t < first.t || t >= end || end <= first.t) return -1;
  const words = caption.split(/\s+/).filter(Boolean);
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  const at = ((t - first.t) / (end - first.t)) * total;
  let n = 0;
  for (let i = 0; i < words.length; i++) {
    n += words[i].length + 1;
    if (at < n) return i;
  }
  return words.length - 1;
}

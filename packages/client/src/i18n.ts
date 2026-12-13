// Card display text by language (specs/004-card-system, FR-004): names, rules text, traits and labels come from a
// locale bundle (data/locales/<lang>.json), falling back to English for anything missing. The pseudo-locale
// ("pseudo", ?lang=pseudo) lengthens and accents every string, to prove layouts cope with other languages.
import type { Locale } from '@wizwar/engine';
// the formatter alone, not the engine's messages and card data: the first screen (menu, lobby) shows neither, so they
// load with the game, the Library, the rules and the Workshop (engineText.ts, ensureEngineText; wiz-war-pjh.5)
import { formatMessage } from '@wizwar/engine/src/msgFormat.js';
import type { Msg } from '@wizwar/engine/src/msg.js';
import type { CardData } from '@wizwar/engine/src/types.js';
import { englishLocale, toLocaleText } from '@wizwar/engine/src/locale.js';
import enUi from '../../../data/locales/en.ui.json';
import enServer from '../../../data/locales/engine/en.server.json';
import { getSetting, setSetting } from './settings';

// English is made from the card data, as tools/locale-extract.ts writes data/locales/en.json (a test keeps the two
// equal): bundling en.json would ship every card's text twice (wiz-war-czh.29). Filled in by installEngineText.
const ENGLISH: Locale = englishLocale([]);
/** Interface text by key (data/locales/<lang>.ui.json); messages use ICU-style placeholders (see format()). */
export type Messages = Record<string, string>;
const own = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')));
// interface text plus the engine's messages (log lines, action labels, rule errors: data/locales/engine/*.json); the
// server's (lobby errors) from the start, the rest with engineText.ts
const ENGLISH_UI: Messages = { ...own(enUi), ...own(enServer) };
const UI_BUNDLES: Record<string, Messages> = { en: ENGLISH_UI };

/** Pseudo-translation of a string: accented letters, about 35% longer, bracketed so clipping shows; placeholders
 * ({icon:los}) are kept as they are. */
const ACCENTS: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', c: 'ç', n: 'ñ', A: 'Å', E: 'É', I: 'Î', O: 'Ø', U: 'Ü', C: 'Ç', N: 'Ñ', y: 'ý', s: 'š' };
const accent = (x: string) => x.replace(/[a-zA-Z]/g, (ch) => ACCENTS[ch] ?? ch);
/** Bracket a pseudo-translated message and lengthen it by ~35% of its template's words. */
function pseudoWrap(out: string, template: string): string {
  const words = template
    .replace(/\{[^{}]*\}/g, '')
    .split(/\s+/)
    .filter(Boolean).length;
  const pad = Array.from({ length: Math.ceil(words * 0.35) }, (_, i) => ['lörém', 'ípsüm', 'dölör', 'šít'][i % 4]).join(' ');
  return `⟦${out}${pad ? ' ' + pad : ''}⟧`;
}

export function pseudo(s: string): string {
  // card text has no nested placeholders, so pseudoWrap counts its words the same
  return pseudoWrap(
    s
      .split(/(\{[^}]+\})/)
      .map((p) => (p.startsWith('{') ? p : accent(p)))
      .join(''),
    s,
  );
}

/** The pseudo-locale, made from English. */
export function pseudoLocale(base: Locale = ENGLISH, direction: 'ltr' | 'rtl' = 'ltr'): Locale {
  const map = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pseudo(v)]));
  return {
    locale: direction === 'rtl' ? 'pseudo-rtl' : 'pseudo',
    name: pseudo(direction === 'rtl' ? 'Pseudo (right to left)' : 'Pseudo'),
    direction,
    labels: { type: map(base.labels.type), range: map(base.labels.range), duration: map(base.labels.duration), energy: pseudo(base.labels.energy) },
    traits: map(base.traits),
    cards: Object.fromEntries(Object.entries(base.cards).map(([id, c]) => [id, { name: pseudo(c.name), text: pseudo(c.text) }])),
  };
}

const BUNDLES: Record<string, () => Locale> = { en: () => ENGLISH, pseudo: () => pseudoLocale(), 'pseudo-rtl': () => pseudoLocale(ENGLISH, 'rtl') };
/** Test languages: English accented and lengthened (pseudo), and the same laid out right to left (pseudo-rtl). */
const isPseudo = (tag: string | null) => tag === 'pseudo' || tag === 'pseudo-rtl';

/** The language in use: ?lang=<tag> for this page, else the Language setting, else English. */
function chosen(): string {
  return getSetting('language.locale') ?? 'en';
}

let current: Locale | null = null;
let currentTag: string | null = null;
/** The active locale bundle (unknown languages fall back to English). */
export function locale(): Locale {
  if (!current) applyLocale(chosen());
  return current!;
}

/** The active language's tag ("en", "pseudo", ...). */
export function lang(): string {
  locale();
  return currentTag!;
}

/** Switch language (also sets <html lang dir>, and is saved as the Language setting). */
export function setLocale(tag: string): void {
  applyLocale(tag);
  setSetting('language.locale', currentTag);
}

function applyLocale(tag: string): void {
  currentTag = BUNDLES[tag] ? tag : 'en';
  current = BUNDLES[currentTag]();
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentTag === 'pseudo' ? 'en-XA' : currentTag === 'pseudo-rtl' ? 'ar-XB' : currentTag;
    document.documentElement.dir = current.direction;
  }
}

/** Languages a player can choose (the pseudo-locale only with ?lang=pseudo). */
export function languages(): { tag: string; name: string }[] {
  return Object.keys(BUNDLES)
    .filter((t) => !isPseudo(t) || isPseudo(currentTag))
    .map((tag) => ({ tag, name: BUNDLES[tag]().name }));
}

// ---------------------------------------------------------------------------------------------- messages

/** Format a message with params, for language `tag` (plural categories from Intl.PluralRules). */
export function format(msg: string, params: Record<string, unknown> = {}, tag = 'en'): string {
  return formatMessage(msg, params, isPseudo(tag) ? 'en' : tag, formatNumber);
}

/** Adds English messages loaded with a lazy chunk (the Library's tutorial captions), so t() finds them. */
export function registerMessages(messages: Messages): void {
  for (const [k, v] of Object.entries(messages)) if (!k.startsWith('_') && !(k in ENGLISH_UI)) ENGLISH_UI[k] = v;
}

let missingKey: ((key: string) => void) | null = null;
/** Called once per interface key missing from every bundle (telemetry logs it). */
export function setMissingKeyHandler(f: ((key: string) => void) | null) {
  missingKey = f;
}
const missingSeen = new Set<string>();

/**
 * Interface text: the message for `key` in the active language (English if missing), with `params` filled in.
 * In the pseudo-locale the English result is accented and lengthened, so untranslated text stands out.
 */
export function t(key: string, params?: Record<string, unknown>): string {
  const tag = lang();
  const msg = (UI_BUNDLES[tag] ?? {})[key] ?? ENGLISH_UI[key];
  if (msg === undefined) {
    if (missingKey && !missingSeen.has(key)) {
      missingSeen.add(key);
      missingKey(key);
    }
    return key;
  }
  // pseudo: accent the message itself, not the names and numbers filled into it (nor nested messages)
  if (!isPseudo(tag)) return format(msg, params, tag);
  // accent only the message's own words (not names, numbers or nested messages), then bracket and lengthen
  const out = formatMessage(msg, params ?? {}, 'en', formatNumber, accent);
  return pseudoWrap(out, msg);
}

/** Number, date and list formatting for the active language. */
export function formatNumber(n: number): string {
  return new Intl.NumberFormat(intlTag()).format(n);
}
/** A size in bytes as megabytes, e.g. "35.2 MB" (offline packs, specs/017-offline-play). */
export function formatMegabytes(bytes: number): string {
  return new Intl.NumberFormat(intlTag(), { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(bytes / 1_000_000);
}
export function formatDate(d: Date | number, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  return new Intl.DateTimeFormat(intlTag(), opts).format(d);
}
export function formatList(items: string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string {
  return new Intl.ListFormat(intlTag(), { style: 'long', type }).format(items);
}
const intlTag = () => (currentTag && !isPseudo(currentTag) ? currentTag : 'en');

/** Keys and placeholders in `messages` that differ from English (for the key-sync check). */
export function keyProblems(messages: Messages): string[] {
  const out: string[] = [];
  const names = (m: string) =>
    [...m.matchAll(/\{\s*([\w.]+)/g)]
      .map((x) => x[1])
      .sort()
      .join(',');
  for (const k of Object.keys(ENGLISH_UI)) {
    if (!(k in messages)) out.push(`missing ${k}`);
    else if (names(messages[k]) !== names(ENGLISH_UI[k])) out.push(`placeholders differ in ${k}`);
  }
  for (const k of Object.keys(messages)) if (!k.startsWith('_') && !(k in ENGLISH_UI)) out.push(`extra ${k}`);
  return out;
}

// the card data and engine messages, once engineText.ts is in
let expansionCards: readonly CardData[] = [];
let engineTextIn = false;
let engineTextLoading: Promise<void> | null = null;

/** Called by engineText.ts: the base cards' English text, the engine's messages, and the (growing) expansion cards. */
export function installEngineText(cards: readonly CardData[], expansion: readonly CardData[], messages: Messages): void {
  for (const c of cards) ENGLISH.cards[c.id] = { name: c.name, text: toLocaleText(c.text) };
  Object.assign(ENGLISH_UI, messages);
  expansionCards = expansion;
  engineTextIn = true;
  if (current && currentTag && isPseudo(currentTag)) current = BUNDLES[currentTag]();
}

/** Whether the cards' text and the engine's messages are in. */
export const engineTextLoaded = () => engineTextIn;

/** Load the cards' text and the engine's messages once: every screen that shows cards or engine text waits for it
 * (App.tsx), and the menu fetches it while idle so entering a match doesn't. */
export function ensureEngineText(): Promise<void> {
  // a load that failed (a dropped connection, the page left mid-load) is tried again by the next caller, not kept
  // as a rejection every later screen would inherit (wiz-war-ino2)
  return (engineTextLoading ??= import('./engineText').then(
    () => undefined,
    (e) => {
      engineTextLoading = null;
      throw e;
    },
  ));
}

/** The expansion cards' English text comes with their code, not with en.json (wiz-war-pjh.5): added once loaded. */
let syncedExpansionCards = 0;
function syncExpansionText() {
  if (expansionCards.length === syncedExpansionCards) return;
  syncedExpansionCards = expansionCards.length;
  for (const c of expansionCards) if (!ENGLISH.cards[c.id]) ENGLISH.cards[c.id] = { name: c.name, text: toLocaleText(c.text) };
  // the pseudo-locales are made from English: rebuild the active one
  if (current && currentTag && isPseudo(currentTag)) current = BUNDLES[currentTag]();
}

export function cardName(defId: string): string {
  syncExpansionText();
  return locale().cards[defId]?.name ?? ENGLISH.cards[defId]?.name ?? CUSTOM_CARDS[defId]?.name ?? defId;
}

export function cardRulesText(defId: string): string {
  syncExpansionText();
  return locale().cards[defId]?.text ?? ENGLISH.cards[defId]?.text ?? CUSTOM_CARDS[defId]?.text() ?? '';
}

/** Player-made cards (specs/012-card-creator): the author's name and text, shown as written in every language, or
 * text generated in the reader's language when the author left it to the game. */
const CUSTOM_CARDS: Record<string, { name: string; text: () => string }> = {};
export function setCustomCardText(defId: string, name: string, text: () => string): void {
  CUSTOM_CARDS[defId] = { name, text };
}

export function traitName(trait: string): string {
  return locale().traits[trait] ?? ENGLISH.traits[trait] ?? trait;
}

export function label(kind: 'type' | 'range' | 'duration', key: string): string {
  return locale().labels[kind][key] ?? ENGLISH.labels[kind][key] ?? key;
}

export type TextPart = { text: string } | { icon: string };
/** Rules text split into runs of words and inline icons ({icon:los}). */
export function textParts(s: string): TextPart[] {
  return s
    .split(/(\{icon:[a-z]+\})/)
    .filter(Boolean)
    .map((p) => (p.startsWith('{icon:') ? { icon: p.slice(6, -1) } : { text: p }));
}

/** Card strings in `loc` that are still the English text (untranslated), as "<card id>.<field>". */
export function untranslated(loc: Locale): string[] {
  const out: string[] = [];
  for (const [id, c] of Object.entries(ENGLISH.cards)) {
    const t = loc.cards[id];
    if (!t || t.name === c.name) out.push(`${id}.name`);
    if (c.text && (!t || t.text === c.text)) out.push(`${id}.text`);
  }
  return out;
}

/** Whether interface text has `key` (in English, so every language falls back to it). */
export function hasKey(key: string): boolean {
  return key in ENGLISH_UI;
}

/** A board object's name: its own message, the card it comes from, or its kind spelled out. */
export function objectName(kind: string, cardDefId?: string): string {
  if (cardDefId) return cardName(cardDefId);
  if (hasKey(`object.${kind}`)) return t(`object.${kind}`);
  // created objects are named after their card: "rosebush" is the card id "conjuring-rosebush"
  syncExpansionText();
  const id = ENGLISH.cards[kind] ? kind : Object.keys(ENGLISH.cards).find((c) => c.endsWith(`-${kind}`));
  if (id) return cardName(id);
  return kind.replace(/-/g, ' ');
}

/** An engine message (log line, action label, prompt, rule error) in the active language; nested messages and
 * card references ({ key: 'card', params: { id } }) are rendered first. */
export function msgText(m: Msg): string {
  if (m.key === 'card') return cardName(String(m.params?.id));
  if (m.key === 'object') return objectName(String(m.params?.kind));
  if (m.key === 'list') return formatList(Object.values(m.params ?? {}).map((x) => (typeof x === 'object' ? msgText(x) : String(x))));
  const params: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(m.params ?? {})) params[k] = typeof v === 'object' && v !== null ? msgText(v) : v;
  return hasKey(m.key) ? t(m.key, params) : m.key;
}

/** Engine text: its message when it has one, else the English text it came with. */
export function engineText(x: { text?: string; label?: string; prompt?: string; msg?: Msg }): string {
  return x.msg ? msgText(x.msg) : (x.text ?? x.label ?? x.prompt ?? '');
}

/** Whether `tag` is a language this client has. */
export function hasLanguage(tag: string): boolean {
  return tag in BUNDLES;
}

/** Whether the language was chosen for this page load with ?lang= (which wins over the profile). */
export function langFromUrl(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).has('lang');
}

// Card display text by language (specs/004-card-system, FR-004): names, rules text, traits and labels come from a
// locale bundle (data/locales/<lang>.json), falling back to English for anything missing. The pseudo-locale
// ("pseudo", ?lang=pseudo) lengthens and accents every string, to prove layouts cope with other languages.
import type { Locale } from '@wizwar/engine';
import en from '../../../data/locales/en.json';

const ENGLISH = en as Locale;

/** Pseudo-translation of a string: accented letters, about 35% longer, bracketed so clipping shows; placeholders
 * ({icon:los}) are kept as they are. */
export function pseudo(s: string): string {
  const ACCENT: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', c: 'ç', n: 'ñ', A: 'Å', E: 'É', I: 'Î', O: 'Ø', U: 'Ü', C: 'Ç', N: 'Ñ', y: 'ý', s: 'š' };
  const parts = s.split(/(\{[^}]+\})/);
  const body = parts.map((p) => (p.startsWith('{') ? p : p.replace(/[a-zA-Z]/g, (ch) => ACCENT[ch] ?? ch))).join('');
  const words = s.replace(/\{[^}]+\}/g, '').split(/\s+/).filter(Boolean).length;
  const pad = Array.from({ length: Math.ceil(words * 0.35) }, (_, i) => ['lörém', 'ípsüm', 'dölör', 'šít'][i % 4]).join(' ');
  return `⟦${body}${pad ? ' ' + pad : ''}⟧`;
}

/** The pseudo-locale, made from English. */
export function pseudoLocale(base: Locale = ENGLISH): Locale {
  const map = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pseudo(v)]));
  return {
    locale: 'pseudo',
    name: pseudo('Pseudo'),
    direction: 'ltr',
    labels: { type: map(base.labels.type), range: map(base.labels.range), duration: map(base.labels.duration), energy: pseudo(base.labels.energy) },
    traits: map(base.traits),
    cards: Object.fromEntries(Object.entries(base.cards).map(([id, c]) => [id, { name: pseudo(c.name), text: pseudo(c.text) }])),
  };
}

const BUNDLES: Record<string, () => Locale> = { en: () => ENGLISH, pseudo: () => pseudoLocale() };

/** The language in use: ?lang=<tag> (also remembered), else the remembered choice, else English. */
function chosen(): string {
  if (typeof location === 'undefined') return 'en';
  const asked = new URLSearchParams(location.search).get('lang');
  try {
    if (asked) localStorage.setItem('wizwar.lang', asked);
    return asked ?? localStorage.getItem('wizwar.lang') ?? 'en';
  } catch {
    return asked ?? 'en';
  }
}

let current: Locale | null = null;
/** The active locale bundle (unknown languages fall back to English). */
export function locale(): Locale {
  current ??= (BUNDLES[chosen()] ?? BUNDLES.en)();
  return current;
}

/** For tests: switch language. */
export function setLocale(tag: string): void {
  current = (BUNDLES[tag] ?? BUNDLES.en)();
}

export function cardName(defId: string): string {
  return locale().cards[defId]?.name ?? ENGLISH.cards[defId]?.name ?? defId;
}

export function cardRulesText(defId: string): string {
  return locale().cards[defId]?.text ?? ENGLISH.cards[defId]?.text ?? '';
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

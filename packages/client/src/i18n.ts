// Card display text by language (specs/004-card-system, FR-004): names, rules text, traits and labels come from a
// locale bundle (data/locales/<lang>.json), falling back to English for anything missing. The pseudo-locale
// ("pseudo", ?lang=pseudo) lengthens and accents every string, to prove layouts cope with other languages.
import type { Locale } from '@wizwar/engine';
import en from '../../../data/locales/en.json';
import enUi from '../../../data/locales/en.ui.json';

const ENGLISH = en as Locale;
/** Interface text by key (data/locales/<lang>.ui.json); messages use ICU-style placeholders (see format()). */
export type Messages = Record<string, string>;
const ENGLISH_UI: Messages = Object.fromEntries(Object.entries(enUi).filter(([k]) => !k.startsWith('_')));
const UI_BUNDLES: Record<string, Messages> = { en: ENGLISH_UI };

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
let currentTag: string | null = null;
/** The active locale bundle (unknown languages fall back to English). */
export function locale(): Locale {
  if (!current) setLocale(chosen());
  return current!;
}

/** The active language's tag ("en", "pseudo", ...). */
export function lang(): string {
  locale();
  return currentTag!;
}

/** Switch language (also sets <html lang dir>, and is remembered). */
export function setLocale(tag: string): void {
  currentTag = BUNDLES[tag] ? tag : 'en';
  current = BUNDLES[currentTag]();
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentTag === 'pseudo' ? 'en-XA' : currentTag;
    document.documentElement.dir = current.direction;
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem('wizwar.lang', currentTag);
  } catch {
    /* private mode: not remembered */
  }
}

/** Languages a player can choose (the pseudo-locale only with ?lang=pseudo). */
export function languages(): { tag: string; name: string }[] {
  return Object.keys(BUNDLES)
    .filter((t) => t !== 'pseudo' || currentTag === 'pseudo')
    .map((tag) => ({ tag, name: BUNDLES[tag]().name }));
}

// ---------------------------------------------------------------------------------------------- messages

type Node = string | { arg: string; kind?: 'plural' | 'select'; cases?: Record<string, Node[]> };

/** Parse an ICU-style message: text, {arg}, {arg, plural, one {...} other {...}}, {arg, select, a {...} other {...}}. */
function parse(msg: string): Node[] {
  let i = 0;
  const nodes = (): Node[] => {
    const out: Node[] = [];
    let text = '';
    while (i < msg.length && msg[i] !== '}') {
      if (msg[i] === '{') {
        if (text) out.push(text);
        text = '';
        i++;
        out.push(argument());
      } else text += msg[i++];
    }
    if (text) out.push(text);
    return out;
  };
  const argument = (): Node => {
    const head = msg.slice(i).match(/^\s*([\w.]+)\s*(?:,\s*(plural|select)\s*,)?/)!;
    i += head[0].length;
    if (!head[2]) {
      i = msg.indexOf('}', i) + 1;
      return { arg: head[1] };
    }
    const cases: Record<string, Node[]> = {};
    for (;;) {
      const m = msg.slice(i).match(/^\s*(=?[\w-]+)\s*\{/);
      if (!m) break;
      i += m[0].length;
      cases[m[1]] = nodes();
      i++; // the case's }
    }
    i = msg.indexOf('}', i) + 1;
    return { arg: head[1], kind: head[2] as 'plural' | 'select', cases };
  };
  return nodes();
}

const parsed = new Map<string, Node[]>();
const plurals = new Map<string, Intl.PluralRules>();

/** Format a message with params, for language `tag` (plural categories from Intl.PluralRules). */
export function format(msg: string, params: Record<string, unknown> = {}, tag = 'en'): string {
  let ast = parsed.get(msg);
  if (!ast) parsed.set(msg, (ast = parse(msg)));
  const rules = plurals.get(tag) ?? new Intl.PluralRules(tag === 'pseudo' ? 'en' : tag);
  plurals.set(tag, rules);
  const render = (ns: Node[], hash?: string): string =>
    ns
      .map((n) => {
        if (typeof n === 'string') return hash !== undefined ? n.replace(/#/g, hash) : n;
        const v = params[n.arg];
        if (!n.kind) return v === undefined ? `{${n.arg}}` : typeof v === 'number' ? formatNumber(v) : String(v);
        const cases = n.cases ?? {};
        if (n.kind === 'plural') {
          const num = Number(v);
          const c = cases[`=${num}`] ?? cases[rules.select(num)] ?? cases.other ?? [];
          return render(c, formatNumber(num));
        }
        return render(cases[String(v)] ?? cases.other ?? [], hash);
      })
      .join('');
  return render(ast);
}

/**
 * Interface text: the message for `key` in the active language (English if missing), with `params` filled in.
 * In the pseudo-locale the English result is accented and lengthened, so untranslated text stands out.
 */
export function t(key: string, params?: Record<string, unknown>): string {
  const tag = lang();
  const msg = (UI_BUNDLES[tag] ?? {})[key] ?? ENGLISH_UI[key];
  if (msg === undefined) return key;
  // pseudo: accent the message itself, not the names and numbers filled into it (nor nested messages)
  return format(tag === 'pseudo' ? pseudo(msg) : msg, params, tag);
}

/** Number, date and list formatting for the active language. */
export function formatNumber(n: number): string {
  return new Intl.NumberFormat(intlTag()).format(n);
}
export function formatDate(d: Date | number, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  return new Intl.DateTimeFormat(intlTag(), opts).format(d);
}
export function formatList(items: string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string {
  return new Intl.ListFormat(intlTag(), { style: 'long', type }).format(items);
}
const intlTag = () => (currentTag && currentTag !== 'pseudo' ? currentTag : 'en');

/** Keys and placeholders in `messages` that differ from English (for the key-sync check). */
export function keyProblems(messages: Messages): string[] {
  const out: string[] = [];
  const names = (m: string) => [...m.matchAll(/\{\s*([\w.]+)/g)].map((x) => x[1]).sort().join(',');
  for (const k of Object.keys(ENGLISH_UI)) {
    if (!(k in messages)) out.push(`missing ${k}`);
    else if (names(messages[k]) !== names(ENGLISH_UI[k])) out.push(`placeholders differ in ${k}`);
  }
  for (const k of Object.keys(messages)) if (!k.startsWith('_') && !(k in ENGLISH_UI)) out.push(`extra ${k}`);
  return out;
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

/** Whether interface text has `key` (in English, so every language falls back to it). */
export function hasKey(key: string): boolean {
  return key in ENGLISH_UI;
}

/** A board object's name: its own message, the card it comes from, or its kind spelled out. */
export function objectName(kind: string, cardDefId?: string): string {
  if (cardDefId) return cardName(cardDefId);
  if (hasKey(`object.${kind}`)) return t(`object.${kind}`);
  if (ENGLISH.cards[kind]) return cardName(kind);
  return kind.replace(/-/g, ' ');
}

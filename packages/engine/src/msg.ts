// Structured text for players (specs/005-localization FR-003): log lines, action labels, prompts and rule errors are
// messages, a key plus params, so each client can show them in its player's language. The engine also renders them
// in English (the canonical text kept in the log, labels and errors, for the server log, tests and older clients).
// English templates: data/locales/engine/en.*.json, ICU-style ({name}, {n, plural, ...}, {x, select, ...}).
import core from '../../../data/locales/engine/en.core.json';
import actions from '../../../data/locales/engine/en.actions.json';
import attacks from '../../../data/locales/engine/en.attacks.json';
import counters from '../../../data/locales/engine/en.counters.json';
import items from '../../../data/locales/engine/en.items.json';
import neutral from '../../../data/locales/engine/en.neutral.json';
import server from '../../../data/locales/engine/en.server.json';
import custom from '../../../data/locales/engine/en.custom.json';
import hexes from '../../../data/locales/engine/en.hexes.json';
import chaos from '../../../data/locales/engine/en.chaos.json';
import necro from '../../../data/locales/engine/en.necro.json';
import { CARD_DEFS } from './data.js';

export type MsgArg = string | number | Msg;
export interface Msg {
  key: string;
  params?: Record<string, MsgArg>;
}
/** Text for players: plain English (not yet keyed) or a message. */
export type Text = string | Msg;

/** All English engine messages by key. */
export const ENGINE_MESSAGES: Record<string, string> = Object.fromEntries(
  [core, actions, attacks, counters, items, neutral, server, custom, hexes, chaos, necro].flatMap((f) => Object.entries(f as Record<string, string>)).filter(([k]) => !k.startsWith('_')),
);

/** A message. */
export function m(key: string, params?: Record<string, MsgArg | undefined | null>): Msg {
  if (!params) return { key };
  const p: Record<string, MsgArg> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) p[k] = v;
  return { key, params: p };
}

/** A card's name, by definition id (rendered in each player's language). */
export function card(defId: string): Msg {
  return { key: 'card', params: { id: defId } };
}

/** A board object's name by kind ("stone-block"), shown as the client names objects. */
export function objectMsg(kind: string, exact = false): Msg {
  return { key: 'object', params: exact ? { kind, exact: 1 } : { kind } };
}

/** A list of texts, shown joined (", " in English). */
export function list(items: Text[]): Msg {
  return { key: 'list', params: Object.fromEntries(items.map((x, i) => [String(i), x])) };
}

export function isMsg(x: unknown): x is Msg {
  return typeof x === 'object' && x !== null && typeof (x as Msg).key === 'string';
}

/** The English text of a message (or plain text as is). */
export function english(x: Text): string {
  if (typeof x === 'string') return x;
  if (x.key === 'card') return CARD_DEFS[String(x.params?.id)]?.name ?? String(x.params?.id);
  // `exact`: the English shows the kind as written ("stone-block"), as some labels always have
  if (x.key === 'object') return x.params?.exact ? String(x.params.kind) : String(x.params?.kind).replace(/-/g, ' ');
  if (x.key === 'list')
    return Object.values(x.params ?? {})
      .map((v) => (isMsg(v) ? english(v) : String(v)))
      .join(', ');
  const template = ENGINE_MESSAGES[x.key];
  if (template === undefined) throw new Error(`Unknown engine message ${x.key}`);
  const params: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x.params ?? {})) params[k] = isMsg(v) ? english(v) : v;
  return formatMessage(template, params, 'en', String);
}

/** `text` as English plus its message, for storing both (`{ label, msg }`). */
export function both(x: Text): { text: string; msg?: Msg } {
  const out = typeof x === 'string' ? { text: x } : { text: english(x), msg: x };
  // a message pasted into a template string by mistake
  if (out.text.includes('[object Object]')) throw new Error(`Message spliced into text: ${out.text}`);
  return out;
}

import { formatMessage } from './msgFormat.js';
export { formatMessage };

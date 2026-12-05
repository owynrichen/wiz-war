// The key bindings (wiz-war-3e3.14.4): one central keymap that the game (moving, direction cues), the 3D camera, the 2D
// board and the settings key read from. Players rebind in Settings → Controls; only the changes are saved
// (`controls.keys` in settings.ts). Enter, Escape, Tab and the player-view keys 5-9 are fixed.
import { t } from './i18n';
import { KEY_ACTIONS, DEFAULT_KEYS, normKey, type KeyAction } from './keyNames';
import { getSetting } from './settings';

export { bindable, checkKeys, DEFAULT_KEYS, KEY_ACTIONS, normKey, RESERVED_KEYS, type KeyAction } from './keyNames';

/** The bindings in force: the defaults with the saved changes over them. */
export function keymap(changes: Partial<Record<KeyAction, string[]>> = getSetting('controls.keys')): Record<KeyAction, string[]> {
  return { ...DEFAULT_KEYS, ...changes };
}

/** The action a key press means (the first one, if two share it), or null. */
export function keyAction(key: string, map = keymap()): KeyAction | null {
  const k = normKey(key);
  for (const a of KEY_ACTIONS) if (map[a].includes(k)) return a;
  return null;
}

export const keyIs = (key: string, action: KeyAction, map = keymap()) => map[action].includes(normKey(key));

/** For each action, the other actions bound to one of its keys. */
export function conflicts(map: Record<KeyAction, string[]>): Partial<Record<KeyAction, KeyAction[]>> {
  const out: Partial<Record<KeyAction, KeyAction[]>> = {};
  for (const a of KEY_ACTIONS) for (const b of KEY_ACTIONS) if (a !== b && map[a].some((k) => map[b].includes(k))) (out[a] ??= []).push(b);
  return out;
}

/** The binding with one slot changed (null clears it), as the changes to save. */
export function rebind(changes: Partial<Record<KeyAction, string[]>>, action: KeyAction, slot: number, key: string | null): Partial<Record<KeyAction, string[]>> {
  const keys = [...keymap(changes)[action]];
  if (key === null) keys.splice(slot, 1);
  else keys[Math.min(slot, keys.length)] = normKey(key);
  const next = { ...changes, [action]: [...new Set(keys)].slice(0, 2) };
  // back to the default: no change to save
  if (next[action]!.join() === DEFAULT_KEYS[action].join()) delete next[action];
  return next;
}

const NAMED = new Set(['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Insert']);

/** A key's name for people, in the interface language. */
export function keyName(key: string): string {
  if (key === ' ') return t('keys.Space');
  if (NAMED.has(key)) return t(`keys.${key}`);
  return key.length === 1 ? key.toLocaleUpperCase() : key;
}

/** The first key bound to an action, named (for tooltips), or a dash when none is. */
export const boundKey = (action: KeyAction, map = keymap()) => (map[action][0] ? keyName(map[action][0]) : '–');

/** Two actions' first keys as "Q/E". */
export const keyPair = (a: KeyAction, b: KeyAction, map = keymap()) => `${boundKey(a, map)}/${boundKey(b, map)}`;

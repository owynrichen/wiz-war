// The key binding actions, their default keys and the check for saved changes (no imports: settings.ts and keymap.ts
// both read it).
export const KEY_ACTIONS = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  'rotateLeft',
  'rotateRight',
  'zoomIn',
  'zoomOut',
  'viewTop',
  'viewAngle',
  'viewFollow',
  'viewFirst',
  'cameraReset',
  'replay',
  'settings',
  'creatureAttack',
] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];

/** Up to two keys per action. */
export const DEFAULT_KEYS: Record<KeyAction, string[]> = {
  moveUp: ['ArrowUp', 'w'],
  moveDown: ['ArrowDown', 's'],
  moveLeft: ['ArrowLeft', 'a'],
  moveRight: ['ArrowRight', 'd'],
  rotateLeft: ['q'],
  rotateRight: ['e'],
  zoomIn: ['r', '+'],
  zoomOut: ['f', '-'],
  viewTop: ['1'],
  viewAngle: ['2'],
  viewFollow: ['3'],
  viewFirst: ['4'],
  cameraReset: ['0'],
  replay: ['p'],
  settings: ['o'],
  creatureAttack: ['x'],
};

/** Keys that can't be bound: confirming, closing, focus moves and the player views. */
export const RESERVED_KEYS = ['Enter', 'Escape', 'Tab', ' ', '5', '6', '7', '8', '9'];
/** Modifier keys alone are never a binding. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph', 'Fn', 'OS', 'Dead', 'Unidentified', 'Process']);

/** One spelling per key: letters lowercase, = and _ read as + and - (the same keys unshifted). */
export function normKey(key: string): string {
  if (key === '=') return '+';
  if (key === '_') return '-';
  return key.length === 1 ? key.toLowerCase() : key;
}

export const bindable = (key: string) => !MODIFIERS.has(key) && !RESERVED_KEYS.includes(key) && key.length > 0 && key.length <= 20;

/** Saved changes (`controls.keys`): checked, unknown actions and bad keys dropped. */
export function checkKeys(v: unknown): Partial<Record<KeyAction, string[]>> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Partial<Record<KeyAction, string[]>> = {};
  for (const [a, keys] of Object.entries(v)) {
    if (!(KEY_ACTIONS as readonly string[]).includes(a) || !Array.isArray(keys)) continue;
    out[a as KeyAction] = keys
      .filter((k): k is string => typeof k === 'string' && bindable(k))
      .map(normKey)
      .slice(0, 2);
  }
  return out;
}

import { CARD_DEFS } from '../data.js';
import type { Frame } from '../types.js';

/** A number in a base card's code that a sealed clone may change (custom/schema.ts BUILTIN_PARAMS); base cards get `dflt`. */
export function num(f: Frame, key: string, dflt: number): number {
  return CARD_DEFS[f.defId]?.params?.[key] ?? dflt;
}

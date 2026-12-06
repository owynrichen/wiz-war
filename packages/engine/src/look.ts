// Wizard appearance (spec 002): one option per slot of the wizard model kit (data/art/wizard-kit.json, the
// single list shared by the picker, the server's validation and the 3D view). Purely cosmetic: rules, legal
// actions, hidden information and the 2D view never read it.
// The look also carries the player's treasure chest style (wiz-war-8ew.5.2, data/art/treasure-kit.json):
// optional, so profiles, matches and replays from before it existed stay valid and get the identity's default.
import kit from '../../../data/art/wizard-kit.json';
import treasureKit from '../../../data/art/treasure-kit.json';

export type LookSlot = 'body' | 'hat' | 'robe' | 'prop';
export type WizardLook = Record<LookSlot, string> & { chest?: string };

export const TREASURE_STYLES: readonly string[] = treasureKit.styles;

/** The default chest style for an identity (a player id, guest id or AI seed): stable for the same identity. */
export function defaultChest(seed: string): string {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TREASURE_STYLES[h % TREASURE_STYLES.length];
}

const validChest = (v: unknown): v is string => typeof v === 'string' && TREASURE_STYLES.includes(v);

export const LOOK_SLOTS = Object.keys(kit.slots) as LookSlot[];
export const LOOK_OPTIONS = kit.slots as Record<LookSlot, string[]>;

/** Exactly one known option for every slot, and nothing else. */
export function isValidLook(v: unknown): v is WizardLook {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o).filter((k) => k !== 'chest');
  if ('chest' in o && !validChest(o.chest)) return false;
  return keys.length === LOOK_SLOTS.length && LOOK_SLOTS.every((s) => typeof o[s] === 'string' && LOOK_OPTIONS[s].includes(o[s] as string));
}

/** A stable look for an identity (player id, guest id, or "<seed>:<seat>" for AI), used until one is chosen. */
export function defaultLook(seed: string): WizardLook {
  // FNV-1a, then a different slice of the hash per slot
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  const look = {} as WizardLook;
  LOOK_SLOTS.forEach((s, i) => {
    const vs = LOOK_OPTIONS[s];
    look[s] = vs[(h >>> (i * 5)) % vs.length];
  });
  look.chest = defaultChest(seed);
  return look;
}

/** Keep the valid slots of a (possibly outdated) look; replace the rest with the identity's default. */
export function sanitizeLook(v: unknown, seed: string): WizardLook {
  const d = defaultLook(seed);
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const look = {} as WizardLook;
  for (const s of LOOK_SLOTS) look[s] = typeof o[s] === 'string' && LOOK_OPTIONS[s].includes(o[s] as string) ? (o[s] as string) : d[s];
  look.chest = validChest(o.chest) ? o.chest : d.chest;
  return look;
}

/** A random look; `random` returns numbers in [0, 1). */
export function randomLook(random: () => number = Math.random): WizardLook {
  const look = {} as WizardLook;
  for (const s of LOOK_SLOTS) look[s] = LOOK_OPTIONS[s][Math.floor(random() * LOOK_OPTIONS[s].length)];
  look.chest = TREASURE_STYLES[Math.floor(random() * TREASURE_STYLES.length)];
  return look;
}

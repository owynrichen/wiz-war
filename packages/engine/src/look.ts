// Wizard appearance (spec 002): one option per slot of the wizard model kit (data/art/wizard-kit.json, the
// single list shared by the picker, the server's validation and the 3D view). Purely cosmetic: rules, legal
// actions, hidden information and the 2D view never read it.
import kit from '../../../data/art/wizard-kit.json';

export type LookSlot = 'body' | 'hat' | 'robe' | 'prop';
export type WizardLook = Record<LookSlot, string>;

export const LOOK_SLOTS = Object.keys(kit.slots) as LookSlot[];
export const LOOK_OPTIONS = kit.slots as Record<LookSlot, string[]>;

/** Exactly one known option for every slot, and nothing else. */
export function isValidLook(v: unknown): v is WizardLook {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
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
  return look;
}

/** Keep the valid slots of a (possibly outdated) look; replace the rest with the identity's default. */
export function sanitizeLook(v: unknown, seed: string): WizardLook {
  const d = defaultLook(seed);
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const look = {} as WizardLook;
  for (const s of LOOK_SLOTS) look[s] = typeof o[s] === 'string' && LOOK_OPTIONS[s].includes(o[s] as string) ? (o[s] as string) : d[s];
  return look;
}

/** A random look; `random` returns numbers in [0, 1). */
export function randomLook(random: () => number = Math.random): WizardLook {
  const look = {} as WizardLook;
  for (const s of LOOK_SLOTS) look[s] = LOOK_OPTIONS[s][Math.floor(random() * LOOK_OPTIONS[s].length)];
  return look;
}

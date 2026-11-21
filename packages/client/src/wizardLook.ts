// Wizard appearance (wiz-war-8ew.20): the wizard model is a kit of interchangeable parts, mesh nodes named
// <slot>-<variant> (data/art/wizard-kit.json, built by tools/blender/wizard.py). A look picks one variant per
// slot; every shared part is always shown.
import kit from '../../../data/art/wizard-kit.json';

export type LookSlot = 'body' | 'hat' | 'robe' | 'prop';
export type WizardLook = Record<LookSlot, string>;

export const LOOK_SLOTS = Object.keys(kit.slots) as LookSlot[];
export const LOOK_VARIANTS = kit.slots as Record<LookSlot, string[]>;

/** Every variant part's node name, e.g. "hat-floppy". */
export const VARIANT_PARTS = new Set(LOOK_SLOTS.flatMap((s) => LOOK_VARIANTS[s].map((v) => `${s}-${v}`)));

/** A stable look derived from an id (a player id), used until the player picks one. */
export function defaultLook(seed: string): WizardLook {
  // FNV-1a, then a different slice of the hash per slot
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  const look = {} as WizardLook;
  LOOK_SLOTS.forEach((s, i) => {
    const vs = LOOK_VARIANTS[s];
    look[s] = vs[(h >>> (i * 5)) % vs.length];
  });
  return look;
}

/** Node names of the variant parts a look shows. */
export function lookParts(look: WizardLook): string[] {
  return LOOK_SLOTS.map((s) => `${s}-${look[s]}`);
}

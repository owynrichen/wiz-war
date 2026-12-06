// Wizard appearance in the client (spec 002). The look model (slots, options, validation, defaults) is shared
// with the server through the engine; this adds the 3D model's part names. The wizard model is a kit of
// interchangeable parts, mesh nodes named <slot>-<variant> (data/art/wizard-kit.json, tools/blender/wizard.py).
import { defaultLook, LOOK_OPTIONS, LOOK_SLOTS, type LookSlot, type WizardLook } from '@wizwar/engine/src/look.js';
import { t } from './i18n';

export { defaultLook, isValidLook, randomLook, sanitizeLook } from '@wizwar/engine/src/look.js';
export type { LookSlot, WizardLook };
export { LOOK_SLOTS };
/** Options per slot (kept under the old name for the Library). */
export const LOOK_VARIANTS = LOOK_OPTIONS;

/** Every variant part's node name, e.g. "hat-floppy". */
export const VARIANT_PARTS = new Set(LOOK_SLOTS.flatMap((s) => LOOK_OPTIONS[s].map((v) => `${s}-${v}`)));

/** Node names of the variant parts a look shows. */
export function lookParts(look: WizardLook): string[] {
  return LOOK_SLOTS.map((s) => `${s}-${look[s]}`);
}

/** The look to show for a player: their match look, or their stable default (older matches). */
export function lookOf(p: { id: string; look?: WizardLook }): WizardLook {
  return p.look ?? defaultLook(p.id);
}

/** A look with one part changed. */
export function withSlot(look: WizardLook, slot: LookSlot, value: string): WizardLook {
  return { ...look, [slot]: value };
}

/** A slot's name and an option's name, in the player's language. */
export const slotLabel = (s: LookSlot) => t(`look.slot.${s}`);
export const optionLabel = (s: LookSlot, v: string) => t(`look.${s}.${v}`);

/** A short description of a look, e.g. "female, mushroom hat, cloak robe, lantern". */
export function describeLook(l: WizardLook): string {
  const parts = { body: optionLabel('body', l.body), hat: optionLabel('hat', l.hat), robe: optionLabel('robe', l.robe), prop: optionLabel('prop', l.prop) };
  return l.chest ? t('look.describeWithChest', { ...parts, chest: t(`chest.${l.chest}`) }) : t('look.describe', parts);
}

// Player-made cards on this device (specs/012-card-creator): their definitions for the engine and the card renderer,
// and their rules text: the author's own, or generated in the reader's language ("Write it for me").
import { blocksText, BUILTIN_PARAMS, CARD_DEFS, toCardData, type CustomCard } from '@wizwar/engine';
import { cardRulesText, msgText, setCustomCardText } from '../i18n';

/** The text the game writes for a card: a sealed clone's original text, in the reader's language, with its numbers
 * changed (a number is replaced where the original text shows the default as a whole number); a building-block card's
 * text is written from its blocks. */
export function generatedText(c: CustomCard): string {
  // building blocks: their own sentences, in the reader's language
  if (c.behavior.kind === 'blocks') return blocksText(c.behavior).map(msgText).join(' ');
  if (c.type === 'energy' || !c.clonedFrom) return '';
  let text = cardRulesText(c.clonedFrom);
  if (c.behavior.kind !== 'builtin') return text;
  const params = c.behavior.params;
  const changes = (BUILTIN_PARAMS[c.behavior.of] ?? []).filter((p) => params[p.key] !== undefined && params[p.key] !== p.default);
  if (!changes.length) return text;
  // one pass, so a number changed into another param's default isn't changed again
  const to = new Map(changes.map((p) => [String(p.default), String(params[p.key])]));
  text = text.replace(/(?<![\p{L}\p{N}])\d+(?![\p{L}\p{N}])/gu, (n) => to.get(n) ?? n);
  return text;
}

/** The author's text in the renderer's notation ([LOS] → the inline icon). */
const authorText = (c: CustomCard) => c.text.replace(/\[LOS\]/g, '{icon:los}');

/** The rules text a card shows. */
export function shownText(c: CustomCard): string {
  return c.text.trim() ? authorText(c) : generatedText(c);
}

/** Make a card (even an invalid draft, for its preview) known to the engine and the renderer by its id. */
export function showCard(c: CustomCard): void {
  CARD_DEFS[c.id] = toCardData(c);
  setCustomCardText(c.id, c.name.trim() || c.id, () => shownText(c));
}

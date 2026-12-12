// Card fit check with the browser's real fonts (specs/004-card-system FR-003): draws every card in a language and
// reports rules text that doesn't fit its box and titles squeezed hard to fit their bar. Loaded only with
// ?cardcheck (packages/client/e2e/cards.mjs drives it).
import { CARD_DEFS } from '@wizwar/engine';
import { CARD_H, CARD_W, drawCard } from './cardRender';
import { cardName, ensureEngineText, setLocale } from './i18n';
import { ensureExpansions } from './expansions';

const FONT = "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif";

export interface CardProblem {
  id: string;
  problem: 'rules overflow' | 'title squeezed';
  detail: string;
}

export async function checkCards(lang: string): Promise<CardProblem[]> {
  // the expansion cards too (their code loads on demand: wiz-war-pjh.5)
  await Promise.all([ensureExpansions(), ensureEngineText()]);
  setLocale(lang);
  if (document.fonts) await document.fonts.ready;
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const g = c.getContext('2d')!;
  const out: CardProblem[] = [];
  for (const def of Object.values(CARD_DEFS)) {
    g.clearRect(0, 0, CARD_W, CARD_H);
    const fitted = drawCard(g, def.id, null);
    if (fitted && !fitted.fits) out.push({ id: def.id, problem: 'rules overflow', detail: `${fitted.lines.length} lines at ${fitted.size}px` });
    // the title is drawn at 26px at the smallest, then condensed into its bar: flag more than 25% condensing
    const bar = CARD_W - 200 - (def.ranges ?? []).length * 72;
    g.font = `26px ${FONT}`;
    const w = g.measureText(cardName(def.id).toUpperCase()).width;
    if (w > bar * 1.25) out.push({ id: def.id, problem: 'title squeezed', detail: `${Math.round((100 * w) / bar)}% of its bar` });
  }
  return out;
}

/** A card drawn at `width` px as a PNG data URL (snapshots). */
export { cardFaceUrl } from './cardRender';

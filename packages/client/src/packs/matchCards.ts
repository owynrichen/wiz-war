// A match's or replay's custom pack on this client (specs/012-card-creator phase 3): its cards (ids scoped to the
// match) become known to the engine and the card renderer, with their names and text.
import { installCustomCards, packUsesExpansions, type CustomCardsConfig } from '@wizwar/engine';
import { ensureExpansions } from '../expansions';
import { showCard } from '../workshop/customCards';
import { matchCards } from './packApi';

/** Make the pack's cards known here (idempotent). */
export function installPackCards(cfg: CustomCardsConfig | null | undefined): void {
  if (!cfg) return;
  installCustomCards(cfg.pack.cards);
  for (const c of cfg.pack.cards) showCard(c);
}

const loaded = new Map<string, Promise<boolean>>();
/** Fetch and install a match's pack once per match. */
export function loadMatchCards(matchId: string): Promise<boolean> {
  let p = loaded.get(matchId);
  if (!p) {
    p = matchCards(matchId).then(async (cfg) => {
      // a pack whose cards use an expansion's mechanics brings that code in first (wiz-war-pjh.5)
      if (cfg && packUsesExpansions(cfg.pack).length) await ensureExpansions(packUsesExpansions(cfg.pack));
      installPackCards(cfg);
      return !!cfg;
    });
    p.catch(() => loaded.delete(matchId));
    loaded.set(matchId, p);
  }
  return p;
}

// The Card Workshop's sandbox (specs/012-card-creator US3): a local practice match with the player's card in hand,
// against one AI, run by the real engine in the browser. It never talks to the match server.
import { INTERPRETER, PACK_SCHEMA, type CustomCard, type MatchConfig } from '@wizwar/engine';

export const HUMAN = 's0';
export const AI = 's1';

/** The sandbox match: the card added to a normal deck, two copies in the player's hand with energy to spend,
 * more of it on top of the deck, and both wizards able to attack from the first turn. */
export function sandboxConfig(card: CustomCard, names: { me: string; ai: string }, seed: string): MatchConfig {
  const energy = card.type === 'energy' ? [] : ['elemental-energy-4', 'thaumaturgy-energy-5'];
  return {
    seed,
    side: 'A',
    schools: ['Elemental', 'Mentalism', 'Thaumaturgy'],
    players: [
      { id: HUMAN, name: names.me },
      { id: AI, name: names.ai },
    ],
    customCards: {
      pack: { schema: PACK_SCHEMA, interpreter: INTERPRETER, name: card.name, description: '', look: card.look.school, cards: [card] },
      mode: 'addToDeck',
    },
    scenario: {
      first: HUMAN,
      players: { [HUMAN]: { hand: [card.id, card.id, ...energy], turnsTaken: 2 }, [AI]: { turnsTaken: 2 } },
      deckTop: [card.id],
    },
  };
}

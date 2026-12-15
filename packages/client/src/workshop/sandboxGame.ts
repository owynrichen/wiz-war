// The Card Workshop's sandbox (specs/012-card-creator US3): a local practice match with the player's card in hand,
// against one AI, run by the real engine in the browser. It never talks to the match server.
// Set-ups (specs/016-workshop-improvements WS-1.3) place the wizards and deal energy before the match starts.
import { INTERPRETER, PACK_SCHEMA, type CustomCard, type MatchConfig, type Pos } from '@wizwar/engine';

export const HUMAN = 's0';
export const AI = 's1';

/** Where the player's wizard starts, relative to the opponent. */
export const PLACES = ['start', 'adjacent', 'sight', 'far', 'wall'] as const;
export type Place = (typeof PLACES)[number];
/** How much energy the player is dealt (speed: the Speedstone too, so each boost moves one square farther). */
export const ENERGY = ['none', 'some', 'lots'] as const;
export type EnergyLevel = (typeof ENERGY)[number];
export interface SandboxSetup {
  place: Place;
  energy: EnergyLevel;
  speed: boolean;
  /** the opponent starts holding only energy, so it has no counter to answer the first spell with */
  calm: boolean;
}
export const DEFAULT_SETUP: SandboxSetup = { place: 'start', energy: 'some', speed: false, calm: false };

const ENERGY_CARDS: Record<EnergyLevel, string[]> = {
  none: [],
  some: ['elemental-energy-4', 'thaumaturgy-energy-5'],
  lots: ['elemental-energy-4', 'thaumaturgy-energy-5', 'elemental-energy-5', 'mentalism-energy-4'],
};

/** The sandbox match: the card added to a normal deck, two copies in the player's hand with energy to spend,
 * more of it on top of the deck, and both wizards able to attack from the first turn. */
/** `pos`: the player's square for the set-up (`placeFor`, in the set-up dialog's chunk); none keeps the normal start. */
export function sandboxConfig(card: CustomCard, names: { me: string; ai: string }, seed: string, setup: SandboxSetup = DEFAULT_SETUP, pos: Pos | null = null): MatchConfig {
  const energy = card.type === 'energy' ? [] : ENERGY_CARDS[setup.energy];
  const config: MatchConfig = {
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
      players: {
        [HUMAN]: { hand: [card.id, card.id, ...energy], turnsTaken: 2, ...(setup.speed ? { items: ['alchemy-speedstone'] } : {}) },
        [AI]: { turnsTaken: 2, ...(setup.calm ? { hand: ['elemental-energy-4'] } : {}) },
      },
      deckTop: [card.id],
    },
  };
  if (pos) config.scenario!.players![HUMAN].pos = pos;
  return config;
}

import type { Msg } from './msg.js';
export type PlayerId = string;
import type { WizardLook } from './look.js';
export type Dir = 'N' | 'E' | 'S' | 'W';

/** A choice made by direction, as the squares it leads through (the last is where it ends), for drawing on the board. */
export interface DirCue {
  dir: Dir;
  path: Pos[];
}
export const DIRS: Dir[] = ['N', 'E', 'S', 'W'];

export interface Pos {
  x: number;
  y: number;
}

export type EdgeKind = 'open' | 'wall' | 'door';

export interface Edge {
  key: string;
  kind: EdgeKind;
  /** board-printed walls/doors vs created by a spell */
  createdBy?: string; // effect id
  cracks: number;
  /** cracks needed to destroy; null = indestructible */
  maxCracks: number | null;
  /** door belongs to this player's home sector (unlocked for them) */
  homeOf?: PlayerId;
  /** door forced open / sealed etc. */
  sealed?: boolean;
  /** Classic Grimoire Remove Lock (specs/019 §2.7): anyone opens this door as their own; absent in base games */
  unlocked?: boolean;
  /** created wall flavour: 'stone' | 'fire' | 'earth' */
  material?: string;
  outer?: boolean;
  destroyed?: boolean;
  /** non-blocking overlay on an open edge, e.g. Wall of Fire */
  overlay?: 'fire' | 'shadow';
  overlayBy?: string;
  sealedBy?: string;
  /** door held open by this wizard (FAQ): open for everyone until their next turn or until they leave it */
  heldBy?: PlayerId;
  /** previous state of an edge replaced by a created wall/door */
  prev?: { kind: EdgeKind; cracks: number; maxCracks: number | null; homeOf?: PlayerId; destroyed?: boolean };
}

export type CardType = 'attack' | 'counter' | 'neutral' | 'item' | 'energy';
export type Range = 'caster' | 'adjacent' | 'los' | 'anywhere' | 'sector' | null;
export type Duration = 'instant' | 'temporary' | 'permanent' | null;

/** A card definition (data/cards/schools/*.json; schema and validation in cardSchema.ts). The English `name`,
 * `text` and `traits` are the source text; display text for every language comes from data/locales. */
export interface CardData {
  id: string;
  name: string;
  school: string;
  /** the type the rules use */
  type: CardType;
  /** every type icon the card shows (some show two, e.g. neutral + counter) */
  types: CardType[];
  /** the range the rules use */
  range: Range;
  /** every range icon the card shows (some show two, e.g. caster + LOS); empty for energy cards */
  ranges: NonNullable<Range>[];
  traits: string[];
  duration: Duration;
  energyValue: number | null;
  text: string;
  copies: number;
  /** key of its painting in data/art/card-illustrations.json (cards in several schools share one) */
  illustration: string;
  images: string[];
  notes?: string;
  /** a player-made card (specs/012-card-creator) */
  custom?: boolean;
  /** a player-made card's look in play (custom/fx.ts; specs/016-workshop-improvements) */
  fx?: import('./custom/fx.js').CardFx;
  /** behaviour key of a sealed clone (the base card's code it runs) */
  implKey?: string;
  /** base card a sealed clone varies (drawn with the variant tint and badge) */
  variantOf?: string;
  /** a sealed clone's changed numbers, read by the base code through num() */
  params?: Record<string, number>;
  /** expansion the card comes from (data/cards/expansions) */
  expansion?: ExpansionId;
  /** energy card kind: flash (spells only), random (one die plus energyValue), totem (1 + Totems in play) */
  energyKind?: 'flash' | 'random' | 'totem';
  /** shows the random-energy die icon: one die of energy when used as an energy card */
  randomEnergy?: boolean;
  /** base card this is a reprint of (same behaviour) */
  reprintOf?: string;
  /** a summon card's creature: base speed (null: moves by its own rule) and printed life */
  creature?: { speed: number | null; life: number };
  /** a player-made item's modifiers while carried (modifiers.ts itemStat) */
  itemMods?: Partial<Record<string, number>>;
}

export interface CardInstance {
  id: string; // unique instance id e.g. c17
  defId: string;
  /** Custom Spellbook: the group deck it belongs to (it is drawn from and discarded to that group's deck) */
  group?: 0 | 1;
}

export type Target =
  | { kind: 'none' }
  | { kind: 'self' }
  | { kind: 'wizard'; playerId: PlayerId }
  | { kind: 'square'; pos: Pos }
  | { kind: 'edge'; key: string }
  | { kind: 'object'; objectId: string }
  | { kind: 'spell'; frameId: string }
  | { kind: 'effect'; effectId: string }
  | { kind: 'treasure'; treasureId: string }
  | { kind: 'sector'; index: number }
  | { kind: 'card'; cardId: string }
  | { kind: 'creature'; creatureId: string };

/** A summoned creature (Bestial Forces, specs/014-bestial-forces/creatures-design.md). */
export interface Creature {
  id: string;
  /** creature kind: 'boggart' | 'genie' | 'grendel' | 'minotaur' | 'drake' | 'totem-spirit' */
  kind: string;
  /** who directs it (the summoner, until Phoenix Flames takes it) */
  controller: PlayerId;
  summoner: PlayerId;
  pos: Pos;
  life: number;
  stun: number;
  /** the summon card's permanent effect: when it ends, the creature dies */
  effectId: string;
  /** treasure id it carries (the Boggart only) */
  carrying?: string;
  /** per-turn state, cleared at its controller's turn start */
  turn?: { activated?: boolean; stunLimited?: boolean; dash?: boolean };
  /** Minotaur: wizard turns (turn numbers) it already attacked in */
  reactedTurn?: number;
}

/** A creature's activation in progress (BF-R5): the wizard can't move and may only cast counters meanwhile. */
export interface Activation {
  creatureId: string;
  movement: number;
  attacks: number;
  moved: boolean;
  /** a spell its attack lets the wizard cast from its square (the Genie) */
  free?: boolean;
}

export interface BoardObject {
  id: string;
  kind: string; // e.g. 'item', 'stone-block', 'rosebush'
  pos: Pos;
  /** card instance behind the object (dropped item or created object) */
  cardId?: string;
  /** effect that created it */
  effectId?: string;
  ownerId?: PlayerId;
  cracks: number;
  data?: Record<string, unknown>;
}

export interface Treasure {
  id: string;
  ownerId: PlayerId;
  pos: Pos | null;
  carriedBy: PlayerId | null;
}

/** A maintained spell or other persistent effect in play. */
export interface Effect {
  id: string;
  cardId: string;
  defId: string;
  casterId: PlayerId;
  target: Target;
  energy: number;
  /** remaining duration tokens for temporary spells; null for permanent */
  tokens: number | null;
  /** maintained effects count against hand size */
  maintained: boolean;
  data: Record<string, any>;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  /** Custom Spellbook: the player's group (0 or 1) */
  group?: 0 | 1;
  /** cosmetic appearance from the match config; never read by the rules */
  look?: WizardLook;
  color: string;
  seat: number;
  pos: Pos;
  life: number;
  alive: boolean;
  hand: string[];
  items: string[]; // carried item card instance ids
  stun: number;
  treasure: string | null; // carried treasure id
  killVP: number;
  /** effect id of current transformation */
  transformation: string | null;
  eliminatedBy?: PlayerId | null;
}

export interface TurnState {
  active: number; // index into players
  number: number; // global turn counter (1-based)
  phase: 'timePasses' | 'moveCast' | 'discardDraw' | 'over';
  movement: number;
  baseSpeed: number;
  attacked: boolean;
  /** attacks made this turn */
  attacks: number;
  boostUsed: boolean;
  /** stunned wizard committed to 'move' or 'attack' */
  stunChoice: 'move' | 'attack' | null;
  stunned: boolean;
  moved: boolean;
  drew: boolean;
  /** per-turn flags for cards */
  flags: Record<string, any>;
  /** squares/door edges held open this turn */
  heldDoor: string | null;
  /** a creature acting (Bestial Forces) */
  activation?: Activation;
}

/** A spell, item use, punch or other counterable event on the resolution stack. */
export interface Frame {
  id: string;
  kind: 'card' | 'use' | 'punch' | 'pickup' | 'creature';
  /** card being cast / item used ('' for punch/pickup) */
  cardId: string;
  defId: string;
  casterId: PlayerId;
  target: Target;
  params: Record<string, any>;
  energy: number;
  energyCardIds: string[];
  modifierCardIds: string[];
  /** square the spell was cast from */
  origin: Pos;
  status: 'open' | 'resolve';
  /** players still to be offered a response */
  queue: PlayerId[];
  isSpell: boolean;
  isAttack: boolean;
  canceled: boolean;
  /** per-player damage reduction from Shield etc. */
  reduce: Record<PlayerId, number>;
  durationReduction: number;
  /** extra modifiers set by counters / cards */
  mods: Record<string, any>;
  /** card should stay out of discard when resolved (became an effect/item) */
  kept?: boolean;
  /** counter frames: the frame being responded to */
  respondsTo?: string;
}

export type Decision =
  | {
      kind: 'respond';
      playerId: PlayerId;
      frameId: string;
    }
  | {
      kind: 'discardToLimit';
      playerId: PlayerId;
      count: number;
    }
  | {
      kind: 'choice';
      playerId: PlayerId;
      prompt: string;
      promptMsg?: Msg;
      /** `cue`: a choice of direction, drawn on the board as the path it leads along (wiz-war-3e3.15) */
      options: { id: string; label: string; msg?: Msg; cue?: DirCue }[];
      /** number of options to pick (default 1); `min` allows fewer */
      pick?: number;
      min?: number;
      handler: string;
      data: Record<string, any>;
    };

export interface GameEvent {
  seq: number;
  turn: number;
  type: string;
  playerId?: PlayerId;
  text: string;
  /** the text as a message, for showing in each player's language (English `text` kept alongside) */
  msg?: Msg;
  data?: Record<string, any>;
}

export interface PlayerConfig {
  id: PlayerId;
  name: string;
  /** the wizard's chosen appearance (cosmetic; spec 002) */
  look?: WizardLook;
}

/** Optional rules from the rulebook (pp. 16-17). Giant Book of Spells = all schools in `schools`. */
export interface OptionalRules {
  /** maintained spells don't count against hand size */
  unclutteredMinds?: boolean;
  /** a wizard whose two treasures both lie in enemy home bases dies (no VP) */
  deadlyTreasures?: boolean;
  /** picking up any object ends the Move and Cast phase */
  heavyItems?: boolean;
  /** created objects are permanent once created, not maintained; the caster cannot end them */
  permanentCreations?: boolean;
  /** win by being sole survivor or having 2 enemy treasures in your home base; kills score nothing */
  treasureHunters?: boolean;
  /** 9th edition (R-02/R-03, specs/018): a 7-card starting hand, and the draw refills the hand to its limit instead of
   * drawing up to 2 */
  refillHand?: boolean;
  /** 9th edition (R-08, specs/018): both of a wizard's treasures start on their home base (the Lair) */
  treasuresOnLair?: boolean;
  /** 9th edition (R-12a, specs/018): an attack the active wizard made that is fully countered (canceled) gives the
   * attack back, so they may attack again that turn */
  reattackAfterCounter?: boolean;
  /** house rule (wiz-war-pjh.4): Teleport follows the Malefic Curses teleport rule, a straight line that wraps, bumping
   * past a Stone Block for 1 damage */
  teleportRule?: boolean;
  /** Bestial Forces: the Minotaur charges a wizard entering its sight always, after asking its controller, or never
   * (absent: ask; wiz-war-pjh.1.20) */
  minotaurCharge?: 'always' | 'ask' | 'never';
}

export interface MatchConfig {
  seed: number | string;
  players: PlayerConfig[];
  side: 'A' | 'B';
  schools?: string[];
  victoryPoints?: number;
  options?: OptionalRules;
  /** fixed starting position (tutorials): board, hands, deck order and dice; see scenario.ts */
  scenario?: Scenario;
  /** player-made cards in this match (specs/012-card-creator): the whole pack, so replays need nothing else */
  customCards?: CustomCardsConfig;
  /** Custom Spellbook optional rule (base rulebook p.17, specs/015): two groups, each with its cantrip and three
   * drafted schools, drawing from its own deck (absent: one shared deck) */
  spellbooks?: SpellbookConfig;
  /** expansions on in this match (absent: none, the base game; specs/013-malefic-curses) */
  expansions?: ExpansionId[];
  /** one shared deck from a fixed list instead of the schools (specs/019 §7: the 9th edition deck); absent: schools */
  deck?: 'ninth-edition';
}

export type ExpansionId = 'malefic-curses' | 'bestial-forces' | 'classic-grimoire';

export interface SpellbookConfig {
  groups: [SpellbookGroup, SpellbookGroup];
}
export interface SpellbookGroup {
  players: PlayerId[];
  cantrip: 'White Cantrip' | 'Black Cantrip';
  /** the three drafted schools */
  schools: string[];
}

export interface CustomCardsConfig {
  pack: import('./custom/schema.js').CustomPack;
  /** content hash of the pack (set by the server) */
  hash?: string;
  /** the host's choice: the pack replaces one of the schools, or is added to the deck */
  mode: 'replaceSchool' | 'addToDeck';
  /** school replaced (default: the last one chosen) */
  replaces?: string;
}

/** A scripted starting position applied on top of a normal match setup (tutorials). Card ids are definition ids. */
export interface Scenario {
  /** who takes the first turn (default: random, as in a normal match) */
  first?: PlayerId;
  players?: Record<PlayerId, ScenarioPlayer>;
  /** cards drawn next, in draw order (the rest of the deck stays shuffled underneath) */
  deckTop?: string[];
  /** die results used before the seeded random dice take over */
  dice?: number[];
  /** creatures already on the board (Bestial Forces; perf and test scenes), each with its summon card in play */
  creatures?: { kind: string; controller: PlayerId; pos: Pos; life?: number; card: string }[];
  /** treasures moved from their printed starts: `${ownerId}:${index}` (0 or 1) -> square */
  treasures?: Record<string, Pos>;
}

export interface ScenarioPlayer {
  /** sector colour, e.g. 'blue' */
  color?: string;
  /** quarter turns clockwise of the player's sector */
  rotation?: number;
  pos?: Pos;
  life?: number;
  hand?: string[];
  items?: string[];
  /** turns already taken (2 or more lets the wizard attack on its first scripted turn) */
  turnsTaken?: number;
  /** damage never takes this wizard below this life (a tutorial wizard who cannot die) */
  minLife?: number;
}

export interface SectorPlacement {
  sectorId: string;
  ownerId: PlayerId;
  origin: Pos; // top-left square on the board
  rotation: number; // quarter turns clockwise
}

export interface PortalEnd {
  pos: Pos;
  /** side of `pos` the portal is on */
  dir: Dir;
}

export interface Portal {
  color: string;
  a: PortalEnd;
  b: PortalEnd;
}

export interface BoardState {
  width: number;
  height: number;
  /** squares that exist on the board, "x,y" */
  squares: Record<string, { sector: number }>;
  edges: Record<string, Edge>;
  sectors: SectorPlacement[];
  homes: Record<PlayerId, Pos>;
  /** portal pairs (3-player layout): stepping off `a` in `a.dir` arrives at `b`, and vice versa */
  portals?: Portal[];
  /** Classic Grimoire Abolish Portals (specs/019 §2.3): closed seams ('we', 'ns') and portal pairs ('portal:<color>');
   * nothing crosses them. Absent in base games */
  closedSeams?: string[];
}

export interface GameState {
  config: MatchConfig;
  rng: number;
  seq: number;
  idCounter: number;
  board: BoardState;
  players: PlayerState[];
  cards: Record<string, CardInstance>;
  deck: string[];
  discard: string[];
  /** Custom Spellbook (specs/015): each group's own draw deck (`deck` is then empty); discards are shared physically
   * but each card goes back to its own group's deck when that deck runs out */
  groupDecks?: string[][];
  objects: BoardObject[];
  treasures: Treasure[];
  effects: Effect[];
  stack: Frame[];
  pending: Decision[];
  turn: TurnState;
  log: GameEvent[];
  winner: PlayerId | null;
  victoryPoints: number;
  options: OptionalRules;
  schools: string[];
  turnsTaken: Record<PlayerId, number>;
  /** fixed die results still to come (scenario); used before the seeded dice */
  dice?: number[];
  /** damage floor per wizard (scenario: a wizard who cannot die) */
  minLife?: Record<PlayerId, number>;
  /** summoned creatures (Bestial Forces); absent in states that predate them */
  creatures?: Creature[];
}

export type Action =
  | { type: 'move'; dir: Dir }
  | { type: 'boost'; cardId: string }
  | { type: 'pickUp'; objectId?: string; treasureId?: string; all?: boolean }
  | { type: 'drop'; cardId?: string; treasure?: boolean }
  | { type: 'punch'; target: Target }
  | { type: 'cast'; cardId: string; target: Target; energyCardIds?: string[]; modifiers?: Modifier[]; params?: Record<string, any>; via?: string }
  | { type: 'useItem'; cardId: string; target: Target; energyCardIds?: string[]; params?: Record<string, any> }
  | { type: 'endEffect'; effectId: string }
  | { type: 'endMoveCast' }
  | { type: 'holdDoor'; key: string; hold: boolean }
  | { type: 'discard'; cardIds: string[] }
  | { type: 'draw'; count: number }
  | { type: 'respond'; cardId?: string | null; target?: Target; energyCardIds?: string[]; params?: Record<string, any> }
  | { type: 'choose'; optionIds: string[] }
  | { type: 'concede' }
  // Bestial Forces creatures (protocol 4)
  | { type: 'activateCreature'; creatureId: string }
  | { type: 'creatureMove'; creatureId: string; dir?: Dir; to?: Pos }
  | { type: 'creatureAttack'; creatureId: string; attack: number; target: Target; params?: Record<string, any> }
  | { type: 'creatureTreasure'; creatureId: string; op: 'pickUp' | 'drop' }
  | { type: 'endActivation' };

export interface Modifier {
  cardId: string;
  /** Astral Projection: square to cast from */
  pos?: Pos;
}

export interface ActionEnvelope {
  playerId: PlayerId;
  action: Action;
}

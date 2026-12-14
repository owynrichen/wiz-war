import { ENGINE_MESSAGES, both, list, m, type Text } from './msg.js';
import { buildBoard, layoutOrigins } from './board.js';
import { ALL_CARDS, BASE_SCHOOLS, CARD_DEFS, COLORS, EXPANSION_CARDS, READY_EXPANSION_SCHOOLS, SECTORS, selectableSchools } from './data.js';
import { applyScenario } from './scenario.js';
import { installCustomCards, packUsesSchools } from './custom/schema.js';
import ninthDeck from '../../../data/cards/decks/ninth-edition.json';
import { hashSeed, randomInt, shuffle } from './rng.js';
import type { CardData, GameEvent, GameState, MatchConfig, PlayerId, PlayerState, SectorPlacement } from './types.js';

export const STARTING_LIFE = 15;
export const MAX_LIFE = 20;
export const HAND_LIMIT = 7;
export const BASE_SPEED = 3;
export const STARTING_HAND = 5;
/** the starting hand with the refillHand option (9th edition) */
export const REFILL_HAND = 7;

export function newId(s: GameState, prefix: string): string {
  s.idCounter += 1;
  return `${prefix}${s.idCounter}`;
}

/** Add a log line: `text` is a message (shown in each player's language) or, until keyed, plain English. */
export function log(s: GameState, type: string, text: Text, playerId?: PlayerId, data?: Record<string, any>) {
  s.seq += 1;
  const { text: en, msg } = both(text);
  const ev: GameEvent = { seq: s.seq, turn: s.turn.number, type, text: en };
  if (msg) ev.msg = msg;
  if (playerId) ev.playerId = playerId;
  if (data) ev.data = data;
  s.log.push(ev);
}

export function player(s: GameState, id: PlayerId): PlayerState {
  const p = s.players.find((pl) => pl.id === id);
  if (!p) throw new Error(`Unknown player ${id}`);
  return p;
}

export function activePlayer(s: GameState): PlayerState {
  return s.players[s.turn.active];
}

export function cardDef(s: GameState, cardId: string): CardData {
  const inst = s.cards[cardId];
  if (!inst) throw new Error(`Unknown card ${cardId}`);
  return CARD_DEFS[inst.defId];
}

export function cardName(s: GameState, cardId: string): string {
  return cardDef(s, cardId).name;
}

export function chooseSchools(s: { rng: number }, requested?: string[], expansions?: MatchConfig['expansions']): string[] {
  const pool = selectableSchools(expansions);
  if (requested && requested.length) {
    const set = new Set(requested.filter((r) => r !== 'White Cantrip'));
    return ['White Cantrip', ...pool.filter((x) => set.has(x))];
  }
  return ['White Cantrip', ...shuffle(s, [...pool]).slice(0, 3)];
}

/** The colours and sector rotations a match's seed gives, before anything else uses the RNG. */
function seatRolls(config: MatchConfig) {
  const rngHolder = { rng: hashSeed(config.seed) };
  const sc = config.scenario?.players ?? {};
  const shuffled = shuffle(rngHolder, [...COLORS]).filter((c) => !config.players.some((p) => sc[p.id]?.color === c));
  const colors: string[] = config.players.map((p) => sc[p.id]?.color ?? shuffled.shift()!);
  const rotations = config.players.map((p) => {
    const rotation = randomInt(rngHolder, 4);
    return sc[p.id]?.rotation ?? rotation;
  });
  return { rngHolder, colors, rotations };
}

/** The schools a match will use (a pack replacing one may drop one of them), without building it: the client loads
 * their code before replaying or rebuilding a match (wiz-war-pjh.5). */
export function matchSchools(config: MatchConfig): string[] {
  if (config.spellbooks) return [...new Set(config.spellbooks.groups.flatMap((g) => [g.cantrip, ...g.schools]))];
  return chooseSchools(seatRolls(config).rngHolder, config.schools, config.expansions);
}

export function createGame(config: MatchConfig): GameState {
  // a player-made pack whose cards use an expansion's mechanics (summons, Shrink, Heal...) turns the expansion rules on
  // (their hooks run only when `expansions` is set), without adding any expansion school to the deck (wiz-war-hyq5); a
  // pack whose only such step etches hexes keeps the plain rules, as before (hexes run without the expansion flag)
  if (!config.expansions && config.customCards && packUsesSchools(config.customCards.pack).some((x) => x !== 'Hexcraft')) config = { ...config, expansions: [] };
  const n = config.players.length;
  if (n < 2 || n > 4) throw new Error('Wiz-War supports 2-4 players');
  const { rngHolder, colors, rotations } = seatRolls(config);
  const origins = layoutOrigins(n);
  const placements: SectorPlacement[] = config.players.map((p, i) => ({ sectorId: `${colors[i]}-${config.side}`, ownerId: p.id, origin: origins[i], rotation: rotations[i] }));
  const { board, treasureStarts } = buildBoard(placements, SECTORS);

  const s: GameState = {
    config,
    rng: rngHolder.rng,
    seq: 0,
    idCounter: 0,
    board,
    players: [],
    cards: {},
    deck: [],
    discard: [],
    objects: [],
    treasures: [],
    effects: [],
    stack: [],
    pending: [],
    turn: {
      active: 0,
      number: 0,
      phase: 'timePasses',
      movement: 0,
      baseSpeed: BASE_SPEED,
      attacked: false,
      attacks: 0,
      boostUsed: false,
      stunChoice: null,
      stunned: false,
      moved: false,
      drew: false,
      flags: {},
      heldDoor: null,
    },
    log: [],
    winner: null,
    victoryPoints: config.options?.treasureHunters ? 2 : (config.victoryPoints ?? 2),
    options: { ...(config.options ?? {}) },
    schools: [],
    turnsTaken: {},
  };

  s.players = config.players.map((p, i) => ({
    id: p.id,
    name: p.name,
    color: colors[i],
    seat: i,
    pos: { ...board.homes[p.id] },
    life: STARTING_LIFE,
    alive: true,
    hand: [],
    items: [],
    stun: 0,
    treasure: null,
    killVP: 0,
    transformation: null,
    ...(p.look ? { look: { ...p.look } } : {}),
  }));
  for (const p of s.players) {
    s.turnsTaken[p.id] = 0;
    treasureStarts[p.id].forEach((pos, i) => {
      const at = config.options?.treasuresOnLair ? board.homes[p.id] : pos;
      s.treasures.push({ id: `t-${p.id}-${i}`, ownerId: p.id, pos: { ...at }, carriedBy: null });
    });
  }

  // Custom Spellbook (specs/015): the schools are the two groups' cantrips and drafted schools
  const books = config.spellbooks;
  const fixed = config.deck === 'ninth-edition' ? (ninthDeck as { cards: { id: string; copies: number }[] }).cards : null;
  s.schools = fixed
    ? [...new Set(fixed.map((c) => CARD_DEFS[c.id]?.school ?? 'Grimoire'))]
    : books
      ? [...new Set(books.groups.flatMap((g) => [g.cantrip, ...g.schools]))]
      : chooseSchools(s, config.schools, config.expansions);
  // the expansion code must be loaded before such a match is built (wiz-war-pjh.5), else its deck would differ
  const missing = s.schools.filter((x) => !(BASE_SCHOOLS as readonly string[]).includes(x) && x !== 'Black Cantrip' && !READY_EXPANSION_SCHOOLS.has(x));
  if (missing.length) throw new Error(`expansion code not loaded: ${missing.join(', ')}`);
  const custom = config.customCards ? installCustomCards(config.customCards.pack.cards) : [];
  if (config.customCards?.mode === 'replaceSchool') {
    const r = config.customCards.replaces;
    const last = s.schools[s.schools.length - 1];
    const drop = r && r !== 'White Cantrip' && s.schools.includes(r) ? r : last !== 'White Cantrip' ? last : null;
    s.schools = s.schools.filter((x) => x !== drop);
  }
  const deck: string[] = [];
  const expansionCards = config.expansions?.length ? EXPANSION_CARDS : [];
  // the 9th edition deck: exactly its list (then any player-made pack added to the deck)
  if (fixed)
    for (const c of fixed)
      for (let k = 0; k < c.copies; k++) {
        const id = newId(s, 'c');
        s.cards[id] = { id, defId: c.id };
        deck.push(id);
      }
  for (const def of [...(fixed ? [] : [...ALL_CARDS, ...expansionCards]), ...custom]) {
    if (!def.custom && !s.schools.includes(def.school)) continue;
    for (let c = 0; c < def.copies; c++) {
      const id = newId(s, 'c');
      s.cards[id] = { id, defId: def.id };
      deck.push(id);
    }
  }
  const hand = config.options?.refillHand ? REFILL_HAND : STARTING_HAND;
  if (books) {
    // each group shuffles the deck it built; a school both groups drafted (not allowed by the server) goes to the first
    const groupOf = (school: string) => books.groups.findIndex((g) => g.cantrip === school || g.schools.includes(school)) as 0 | 1;
    s.groupDecks = [[], []];
    for (const id of deck) {
      const def = CARD_DEFS[s.cards[id].defId];
      // a player-made pack added to the deck goes into both decks, alternately
      const g = def.custom ? ((s.groupDecks[0].length <= s.groupDecks[1].length ? 0 : 1) as 0 | 1) : groupOf(def.school);
      s.cards[id].group = g;
      s.groupDecks[g].push(id);
    }
    s.groupDecks = s.groupDecks.map((d) => shuffle(s, d));
    for (const p of s.players) p.group = books.groups[1].players.includes(p.id) ? 1 : 0;
    s.deck = [];
    for (let r = 0; r < hand; r++) for (const p of s.players) p.hand.push(s.groupDecks[p.group!].pop()!);
  } else {
    s.deck = shuffle(s, deck);
    for (let r = 0; r < hand; r++) for (const p of s.players) p.hand.push(s.deck.pop()!);
  }

  s.turn.active = randomInt(s, n);
  if (config.scenario) applyScenario(s, config.scenario);
  if (fixed) log(s, 'setup', m('log.setupNinthDeck', { name: s.players[s.turn.active].name }));
  else log(s, 'setup', m('log.setup', { schools: list(s.schools.map((x) => (ENGINE_MESSAGES[`school.${x}`] ? m(`school.${x}`) : x))), name: s.players[s.turn.active].name }));
  return s;
}

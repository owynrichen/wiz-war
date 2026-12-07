# Data model: Card Creator

All types live in a new engine module `packages/engine/src/custom/` (schema, validate, migrate, interpreter) so the
client, server and AI share one implementation.

## CustomCard (`wizwar-card@1`)

```ts
interface CustomCard {
  schema: 'wizwar-card@1';
  id: string;                 // 'u-' + 10 base32 chars, random at creation; never a base id
  clonedFrom?: string;        // base defId, informational only
  name: string;               // ≤ 32 chars, filtered
  look: { school: School; illustration: string }; // art: existing illustration key + school badge; frame adds a custom seal (variant tint+badge for builtin clones)
  type: CardType; types: CardType[];
  range: Range | null; ranges: Range[];
  duration: Duration | null;
  traits: Trait[];            // closed list from cardSchema.ts
  energyValue: number | null; // energy cards 1..9
  copies: number;             // 1..6
  text: string;               // author's rules text ≤ 400 chars, [LOS] icons; or '' to use generated text
  behavior: Behavior;
}

type Behavior =
  | { kind: 'blocks'; cast?: Ability; counter?: Ability; item?: ItemSpec }
  | { kind: 'builtin'; of: string /* base slug */; params: Record<string, number> } // sealed clone, exposed numbers only
  | { kind: 'script'; lang: string; src: string }; // reserved: rejected by validate in v1

interface Ability {
  target: TargetSpec;
  attack?: boolean;           // default: type === 'attack'
  unevadable?: boolean;
  steps: Step[];              // 1..8
}

type TargetSpec =
  | { kind: 'self' }
  | { kind: 'wizard'; range: Range; self?: boolean; others?: boolean }
  | { kind: 'wizardOrObject'; range: Range }
  | { kind: 'square'; range: Range; empty?: boolean }
  | { kind: 'edge'; range: Range; is: 'open' | 'wall' | 'door' | 'wallOrDoor' }
  | { kind: 'frame'; of: 'attack' | 'neutral' | 'any' | 'targetsMe' }   // counters
  | { kind: 'area'; shape: 'adjacentSquares' | 'lineOfSight' | 'sector' };

type Expr = number | { energy: true; add?: number; mul?: 1 | 2 } | { count: CountOf; add?: number; max?: number };
type CountOf = 'targetItemsWithTrait:<Trait>' | 'casterItems' | 'targetStun' | 'cardsInCasterHand';

type Step =
  | { do: 'damage'; amount: Expr; element?: 'fire' | 'water' | 'lightning'; physical?: boolean; perPoint?: boolean }
  | { do: 'stun'; amount: Expr }
  | { do: 'heal'; amount: Expr; who: 'caster' | 'target' }
  | { do: 'draw'; amount: Expr; who: 'caster' | 'target' }
  | { do: 'discardRandom'; amount: Expr }
  | { do: 'teleport'; who: 'caster' | 'target'; to: 'targetSquare' | 'home' }
  | { do: 'push'; distance: Expr; dir: 'away' | 'toward' }
  | { do: 'createEdge'; edge: 'wall' | 'door'; cracks: number /* 1..10, or 0 = indestructible not allowed */ }
  | { do: 'damageEdge'; amount: Expr } | { do: 'destroyEdge'; splash?: number }
  | { do: 'createObject'; object: 'rosebush' | 'thornbush' | 'stone-block' | 'dust-cloud' | 'tacks' }
  | { do: 'cancelFrame' } | { do: 'reflectFrame' }
  | { do: 'status'; status: StatusKey; tokens?: number /* temporary */ }   // phase 3: invisible, strength, shatter, ...
  | { do: 'if'; cond: Cond; then: Step[]; else?: Step[] };                  // depth ≤ 2

type Cond =
  | { targetHasTrait: Trait } | { targetLifeAtMost: number } | { casterInHome: true }
  | { roll: { atLeast: number } }   // uses s.rng via the engine die
  | { energySpentAtLeast: number };

interface ItemSpec {               // phase 3
  uses?: Ability[];                // active uses while carried
  modifiers?: Modifier[];          // passive while carried
}
type Modifier = { stat: 'speed' | 'handLimit'; add: number /* -2..2 */ } | { damageTaken: number /* -2..2 */ } | { immune: 'fire' | 'water' | 'lightning' };
```

## CustomPack (`wizwar-pack@1`)

```ts
interface CustomPack {
  schema: 'wizwar-pack@1';
  interpreter: 1;              // behaviour version the cards were written for
  name: string;                // ≤ 40
  description: string;         // ≤ 280
  look: School;                // badge in lobby
  cards: CustomCard[];         // 1..40 definitions, total copies ≤ 60
  author?: { name: string; aid: string }; // set by the server on publish
  code?: string;               // set by the server
  createdAt?: number;
}
```

Serialized size: ≤ 4 KiB per card, ≤ 64 KiB per pack (canonical JSON, keys sorted, used for the content hash).

## Match integration

```ts
interface MatchConfig {        // added
  customCards?: { pack: CustomPack; hash: string; mode: 'replaceSchool' | 'addToDeck'; replaces?: string }; // host chooses the mode
}
```

`GameState` gets a definition resolver: `cardDef` looks up `s.config.customCards.pack.cards` by id before
`CARD_DEFS` (built once per state into a non-serialized cache). `implFor(defId)` returns the interpreter's `CardImpl`
for `u-` ids, keyed by id, never by name.

## Server store record

`{ code, hash, pack, author: { name, aid }, guestHash, createdAt, lastUsedAt, hidden?: { at, by, reason }, deleted?: { at, by }, promoted?: { at, by }, log: [{ at, by, action }], reports: n }`.
Deletes are soft (restorable by the author or a moderator); promoted packs are never evicted; retention is 180 days
after `lastUsedAt` unless a stored replay references the hash
in `data/packs/<code>.json` (same JSON-file-store pattern as reports), indexed by hash for dedupe.

## Draft (client)

`{ id, card: CustomCard, updatedAt }` in IndexedDB `wizwar-workshop` (drafts and the player's packs). Not synced.

## Limits (hard, `custom/limits.ts`)

| Limit | Value |
|---|---|
| Steps per ability | 8; `if` depth 2 |
| Any amount after expressions | 0..12 (damage), 0..6 (stun, draw, heal) |
| Push distance | ≤ 3 |
| Status tokens | ≤ 5 |
| Copies per card / pack total | 6 / 60 |
| Cards per pack | 40 |
| Card text / card name / pack name / pack description | 400 / 32 / 40 / 280 chars |

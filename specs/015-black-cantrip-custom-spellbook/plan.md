# Plan: Black Cantrip and the Custom Spellbook rule

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-pjh.2`

## Black Cantrip

- **Data**: `data/cards/schools/black-cantrip.json`, `school: 'Black Cantrip'`, `expansion: 'black-cantrip'` (or the
  product that holds it). `setup.ts` builds the deck from the chosen cantrip set instead of always White Cantrip.
- **Engine**: mostly building-block cards (the card creator re-expressed Create Wall and Destroy Wall from White
  Cantrip with parity); new steps only if BC-0.2 finds them; bespoke code for the rest.
- **Versioning**: `cantrip` absent means White, so no `RULES_VERSION` bump; protocol gets the lobby field.
- **AI**: no new mechanic expected; values come from the state score. If a card adds a new mechanic, it gets the same
  evaluation work as Malefic Curses' cards.
- **Art and audio**: 12 illustrations (≈ 1 h GPU with redos), a school icon, ≈ 4 sounds; Owyn approves as one batch.
- **Library and rules**: a Black Cantrip school page and a rules-reference note on choosing the cantrip deck.

## Custom Spellbook

### Engine options (choose after BC-0.1)

| Option | When | Engine change | Size |
|---|---|---|---|
| A. Shared deck from picks | the rule builds one deck from every player's chosen cards or schools | `setup.ts` deck building from `MatchConfig.spellbooks`; nothing else | S |
| B. Personal decks | each player draws from their own deck | `PlayerState.deck`, `discard`; draw, shuffle-when-empty, discard-pile and "draw from the deck" cards (Spellstone, Brainstone, Second Sight, Thought Steal…) look at the player's deck; `viewFor` redaction per player; restore and replay fixtures | L (≈ 4 d) |

B is a new state shape but only in matches with the option, so **no `RULES_VERSION` bump** for existing matches; the
deck functions get a parity test (option off → identical states, golden hashes).

### Building UI

A **Spellbook** step in the waiting room after the host locks settings: a card picker (Library card faces, filters by
school, counts against the limits, validation messages), presets ("three random schools"), import/export of a list,
and a countdown (`Countdown.tsx`); an unfinished book is auto-filled from presets. Phone layout (tabs like the
Workshop). Strings in `en.ui.json`; e2e in `2d-a11y` and `2d-phone`.

### Server and protocol

New lobby message `setSpellbook` (validated, rate-limited, ≤ 16 KiB payload), held privately per seat, embedded in
the config at start; `PROTOCOL_VERSION` bump. Stored matches keep the books in their config.

### AI

A deterministic book-builder (`packages/ai`): pick schools that suit its play style (attack-heavy plus counters),
seeded from the match seed; the in-match AI needs nothing new for option A, and only per-player deck awareness in
its draw expectations for option B.

### Mixing with custom packs

With `addToDeck` the pack's cards appear in the picker; with `replaceSchool` the replaced school is removed from it.

## Testing

Scenario tests per Black Cantrip card; deck-building property tests (every book within limits; same seed → same AI
book); option B parity (option off is identical); restore fixture with spellbooks; e2e building on phone and desktop.

## Risks

- **Unknown source**: the card list and rule text may be in a product not on the share; the plan may change size.
- **Option B** touches every draw path; parity tests and golden hashes guard it.
- **Lobby time**: building delays starts; a timer and presets keep matches moving.

## Open questions for Owyn

1. Where do Black Cantrip and the Custom Spellbook rule come from (which product, are the scans on the share)?
2. Can White and Black Cantrip be mixed in one match?
3. Should custom-pack cards be allowed in spellbooks?
4. How long should building take before auto-fill (default 2 minutes)?
5. Should books be saved per guest for reuse (stored like drafts in IndexedDB only, or on the server)?

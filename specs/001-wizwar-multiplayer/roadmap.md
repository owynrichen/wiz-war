# Roadmap & Options after v1

v1 delivers a playable game: the base rules, the 7 base schools, online play
with AI opponents, and a browser client. This document lists what could come
next and the main tradeoffs. The actionable items are tracked as beads; the IDs
are shown in brackets.

## 1. Rules fidelity (v1.1)

These close the simplifications listed in `ambiguities.md`. Each one is small
and has a known shape.

- **Astral Projection modifier** [wiz-war-yiw.1]: let players pick the
  cast-from square in the UI, and offer variants for each candidate square.
  Watch how many options this creates.
- **Caster-placed Booby Trap tokens** [wiz-war-yiw.2]: needs a multi-square
  picker in the UI (a "pick N squares" choice).
- **Fire Darts split across targets** [wiz-war-yiw.3]: needs a "distribute N
  among targets" choice.
- **Holding doors open** [wiz-war-yiw.4]: adds held-door state that lasts until
  the holder's next turn, per the FAQ.
- **Real portal pairs on the 3-player board** [wiz-war-yiw.5]: replaces the
  wrap-around approximation.
- **Extra Arms: pick up all items for 1 movement point** [wiz-war-yiw.6].
- **Player-chosen push direction** [wiz-war-yiw.7]: currently Featherweight and
  Big Man pushes choose the direction automatically. This needs a mid-resolution
  prompt.
- **Wall of Earth blocks movement** [wiz-war-yiw.8]: Lightning Bolt paths and
  knockback should also stop at it.
- **Optional rules as match settings** [wiz-war-yiw.9]: Uncluttered Minds,
  Deadly Treasures, Heavy Items, Permanent Creations, and Treasure Hunters.
- **Card data verification pass** [wiz-war-yiw.10]: re-check the cards whose range
  or type icons were uncertain against the images.

## 2. UX & presentation

- **Clearer spell lifecycle** [wiz-war-3e3.1]: show duration on hover, show
  "ends next turn" banners, and make an "ended" event visible in the log. This
  came out of the Strength confusion, which turned out to be correct behavior.
- **Confirmations** [wiz-war-3e3.2]: ask before ending Move & Cast with movement
  or cards left, and before discarding.
- **Animations and sound** [wiz-war-3e3.3]: show spell effects, damage numbers,
  and wizard movement.
- **In-app rules reference and tutorial** [wiz-war-3e3.4].
- **Accessibility and responsive layout** [wiz-war-3e3.5]: run a WCAG 2.1 AA
  audit (per the constitution) and add a tablet layout.
- **Board debug overlay** [wiz-war-3e3.6]: draw the digitized walls over the
  board art, to verify the scans.

## 3. Multiplayer & platform

- **Persistence** [wiz-war-s4v.1]: store each match's config and action log so
  games survive a server restart. Because the engine is deterministic, saving
  the actions is enough to rebuild the state.
- **Replay export and viewer** [wiz-war-s4v.2]: needed for FR-007 (replayable
  transcript).
- **Turn timer for human players** [wiz-war-s4v.3]: today only the
  counter-spell prompts time out.
- **Chat and emotes** [wiz-war-s4v.4].
- **Accounts** (optional, deferred by the spec) [wiz-war-s4v.5]. The options:
  - Keep guest tokens (current).
  - Add magic-link email login.
  - Add OAuth. This needs the security review called for in the constitution.
- **Deployment** [wiz-war-s4v.6]: a Dockerfile, plus deploy to a single small VM.
  The current in-memory, single-process design scales to many matches per
  instance. Adding more instances would need sticky sessions or match sharding.
- **Security hardening** [wiz-war-s4v.7]: rate limits, message size limits, and
  origin checks.

## 4. AI

- **Stronger Competitive AI** [wiz-war-x0f.1]: plan multiple steps within a turn
  (reach a target, then attack), and predict opponents' counter spells. The
  options:
  - **Beam search over action sequences:** cheap and effective.
  - **MCTS with random rollouts:** stronger, but costs much more CPU.
- **AI style classification test, SC-003** [wiz-war-x0f.2]: measure how
  distinctly the three styles behave, aiming for ≥80% classification accuracy.

## 5. Content

- **Expansions** [wiz-war-pjh.1]: Bestial Forces (Totem, Mythology, Necromancy)
  and Malefic Curses (Hexcraft, Chaos, Draconic). The card images and OCR
  already exist in `assets/`. This needs creatures/totems and curse mechanics in
  the engine.
- **Black Cantrip and the Custom Spellbook rule** [wiz-war-pjh.2].

## 6. Release readiness

- **Replace the scanned art with original art** [wiz-war-830.1]: the art must
  match the original style (spec Clarification 1). This also needs an art review
  and sign-off workflow (FR-004).
- **90% coverage gate in CI** [wiz-war-830.2]: required by the constitution.
- **Licensing review of rules text and assets** [wiz-war-830.3].

## Suggested order

1. Release readiness: the CI coverage gate.
2. Persistence and replay.
3. Deployment and security.
4. Rules fidelity items.
5. UX polish.
6. Stronger AI.
7. Expansions.
8. Art replacement. This one is a hard blocker for any *public* release, so it
   can be done in parallel by an artist.

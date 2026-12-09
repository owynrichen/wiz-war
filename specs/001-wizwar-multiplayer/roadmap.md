# Roadmap & Options after v1

v1 delivers a playable game: the base rules, the 7 base schools, online play
with AI opponents, and a browser client. This document lists what could come
next and the main tradeoffs. The actionable items are tracked as beads; the IDs
are shown in brackets.

## 1. Rules fidelity (v1.1): done (PRs #12, #13, #17–#20)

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

## 1b. 3D game UI (alongside 2D) [wiz-war-7cc]

An optional 3D view that players can switch to in-game, next to the existing
2D SVG board. It is blocked by Rules fidelity v1.1, so the rules settle before a
second renderer is built on them.

Both views share one interaction layer. Both are driven by the server's
legal-action list, so a rule change automatically shows up in both and only
needs to be tested once.

- **Spike: 3D stack and reuse** [wiz-war-7cc.1]: evaluate three.js with
  react-three-fiber and drei. The 3D scene shell and card renderer on
  `origin/001-wizwar-multiplayer` (`frontend/`) are reuse candidates.
- **Extract the shared interaction layer** [wiz-war-7cc.2]: move the logic out
  of the 2D `Game.tsx` into a `useGameInteraction` hook, with no change in
  behavior.

The spike and the extraction must be done before the following tasks:

- **2D/3D view toggle** [wiz-war-7cc.3]: a per-user setting, with the 3D
  bundle lazy-loaded only when chosen.
- **3D board** [wiz-war-7cc.4]: sectors textured with the board art; walls,
  columns, and doors extruded from the digitized data; created and destroyed
  walls, Wall of Fire, and cracks.
- **Camera controls** [wiz-war-7cc.5]: orbit, zoom, and pan; preset views;
  keyboard support.
- **Pieces** [wiz-war-7cc.6]: wizards, transformations, treasures, and objects.
- **Picking and target highlights** [wiz-war-7cc.7]: raycast picking for every
  kind of target.
- **3D hand and cards** [wiz-war-7cc.8]: hover zoom, and drag a card onto a
  target.
- **Animations and spell effects** [wiz-war-7cc.9]: movement, fireball,
  lightning, and damage numbers. Respects reduced-motion settings.
- **Performance budget and fallback** [wiz-war-7cc.10]: 60 fps target, WebGL
  detection with automatic fallback to 2D, and a bundle size budget.
- **Accessibility and tests** [wiz-war-7cc.11]: keyboard play, plus a
  Playwright E2E game and visual snapshots in 3D mode.

## 1c. 3D models & animation: tabletop presentation [wiz-war-8ew]

This comes after the 3D game UI epic. It replaces the procedural 3D shapes
with modeled, animated pieces styled after the card and board art, so the 3D
view feels like the physical tabletop game: painted miniatures on coloured
bases, chunky tokens, a wooden table, and warm lighting.

**Who does what:** engineering can build the pipeline, the animation and
lighting code, and stand-in models. The final sculpted models need a 3D artist
or an approved asset source, under the same licensing rules as the 2D art
(wiz-war-830.1, wiz-war-830.3).

Tasks:
- 3D art direction and model style guide
- model pipeline: glTF with Meshopt and KTX2 compression, lazy loading, art
  manifest entries, and size budgets
- wizard miniatures with idle, walk, cast, hit, and death animations
- transformed-form models
- treasure, trap, and item models
- created-object models
- spell effects
- tabletop presentation: table, thick tiles, lighting, dice, life dials
- performance work: level of detail and instancing
- art approval for models (FR-004)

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
- **Black Cantrip and the Custom Spellbook rule** [wiz-war-pjh.2]. Plans: [013 Malefic Curses](../013-malefic-curses/plan.md), [014 Bestial Forces](../014-bestial-forces/plan.md), [015 Black Cantrip and Custom Spellbook](../015-black-cantrip-custom-spellbook/plan.md) (draft, 2026-12-09).

## 6. Release readiness

- **Done: 90% coverage gate in CI** [wiz-war-830.2].
- **Done (draft): art manifest** [wiz-war-830.5]. `data/art/manifest.json`
  tracks the image, source, and approval status of every card, board, and
  token. The client resolves art through it, and `npm run art:check --
  --production` is the release check for public builds.
- **Deferred: replace the scanned art with original art** [wiz-war-830.1]. The
  art must match the original style (spec Clarification 1). The brief is in
  `docs/release/art-replacement-brief.md`.
- **Deferred: art review workflow, FR-004** [wiz-war-830.6]. Approvals are
  recorded in the art manifest.
- **Deferred: licensing review of rules text and assets** [wiz-war-830.3]. See
  `docs/release/licensing-review.md`.

## Suggested order

1. ~~Release readiness: the CI coverage gate~~ (done).
2. Persistence (done) and replay.
3. Deployment. Security hardening is done.
4. Rules fidelity items.
5. 3D game UI (starting with the spike and shared interaction layer).
6. UX polish.
7. Stronger AI.
8. Expansions.
9. Art replacement. This one is a hard blocker for any *public* release, so it
   can be done in parallel by an artist.

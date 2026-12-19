# Feature Specification: Special Effects Revamp

**Feature Branch**: `003-special-effects` (work lands on `main`)
**Created**: 2026-11-24
**Status**: Implemented
**Tracking**: beads `wiz-war-txh.1` (epic `wiz-war-txh`; the effect families are `wiz-war-txh.2`-`.8`)
**Input**: User direction: "Revamp all the special effects, including the dust cloud", to match the painterly
miniatures. Decided with Owyn (2026-11-24): a mix of modelled shapes and painted flipbooks; dramatic rather
than subtle; simplified versions on the 2D board; visuals only (sound comes later, `wiz-war-3e3.3`).

## Context

The pieces on the board are now painted, chibi tabletop miniatures (docs/3d-style-guide.md). The spell effects
around them are still the first procedural placeholders: plain spheres, rings, boxes and additive puffs
(`packages/client/src/Spells3D.tsx`, `Board3D.tsx`). They look flat next to the models, and many spells share one
generic ring. The Library's "Spell effects" section lists 14 effects today.

This feature sets the look and the shared toolkit for effects, then remakes every effect family on top of it.

## Look (decided)

- **Mixed media.** Solid things are modelled meshes with the miniatures' flat-colour, baked-shade look: rocks,
  debris, crystal and ice shards, lightning, darts, the fireball's core, water bolts. Soft things are painted
  flipbooks (animated sprite sheets rendered from Blender, hand-painted in feel): fire, smoke, dust, mist,
  splashes, sparks, magic glows and auras.
- **Dramatic.** Big spells get a real moment: anticipation on the caster, travel, a strong impact with a flash
  that lights nearby pieces and the board, debris or smoke that lingers briefly, and a short camera shake for
  the heaviest hits. Small spells stay short.
- **School colours** stay the identity cue (the school-coloured ring today), carried into auras, trails and
  glows.
- **Readable.** However dramatic, the game state is never hidden for long: effects clear from the squares
  involved within about a second of the impact, and lasting effects (Fog, Dust Cloud, Flood, Wall of Fire) keep
  pieces readable through them.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Spells feel like magic (Priority: P1)

A player casts a Fireball at an opponent. Their wizard winds up (cast-target clip), a glowing ball of flame with
a smoky trail arcs across the board, and bursts on impact in a flash of fire that lights the walls and pieces
around it, throws sparks, and leaves a curl of smoke that drifts away. Everyone at the table sees the same
thing at the same moment.

**Why this priority**: Casting spells is the heart of the game; the projectiles are the most frequent big
moments.

**Independent Test**: In the Library's Spell effects section, play each projectile effect; in a game, cast
each one and watch it from both the caster's and a spectator's client.

**Acceptance Scenarios**:

1. **Given** a game in 3D, **When** a player casts Fireball, Waterbolt, Fire Darts or Lightning Bolt at a target,
   **Then** the effect travels from the caster to the target, impacts on the target, and is timed with the
   caster's cast clip and the target's hit or hit-heavy clip.
2. **Given** an impact, **When** it happens, **Then** nearby pieces and the board are lit by it (a short flash of
   light in the effect's colour), and the heaviest hits shake the camera briefly (not with reduced motion).
3. **Given** any effect, **When** it ends, **Then** nothing is left on the board that wasn't there before (except
   lasting effects, which follow the game state).

---

### User Story 2 - One toolkit, consistent look (Priority: P1)

An artist (or the agent) can add an effect by combining shared building blocks: a flipbook sprite, a modelled
part, a trail, a burst of particles, a flash of light, a camera shake, each with timing. Effects are reviewed in
the Library like models are.

**Why this priority**: Every later effect family depends on it; it keeps them consistent and cheap.

**Independent Test**: The Library previews every effect on demand, on a neutral board square, with replay; the
style guide documents the building blocks; a sample effect uses each block.

**Acceptance Scenarios**:

1. **Given** the toolkit, **When** an effect is defined, **Then** it is described as data (blocks and timings) and
   played by one shared player, in 3D and as a simplified 2D version.
2. **Given** a flipbook sheet rendered in Blender, **When** it is added to the shared folder and synced, **Then** it
   is listed in the art manifest like any other asset (with review status) and checked by the budget script.

---

### User Story 3 - Lasting effects on the board (Priority: P2)

Dust Cloud fills its square with churning, painterly grit; Fog drifts in soft banks; Flood rises as water with
ripples and foam; Wall of Fire burns along its border, lighting the pieces around it. They last as long as the
game says, and pieces in them stay readable.

**Independent Test**: Cast each in a game and in the Library; check the pieces inside remain identifiable from
the default and top views.

**Acceptance Scenarios**:

1. **Given** a Dust Cloud on a square with a wizard in it, **When** viewed from the default camera, **Then** the
   wizard's colour and silhouette can still be made out.
2. **Given** a lasting effect, **When** it ends (dispelled, expired), **Then** it dissipates rather than vanishing.

---

### User Story 4 - Feedback for everything that happens (Priority: P2)

Damage throws hit sparks and a painted damage number; healing glows; a wizard's death has its own moment
(replacing the red pillar); stuns, teleports, portals and transformations each have an effect that pairs with
the wizard's clip; casting shows an aura in the school's colour on the caster and a mark on the target;
counterspells raise a ward; dispels unravel; boosts flourish.

**Independent Test**: Each feedback effect plays in the Library and in a scripted game; the AI-vs-AI e2e journey
runs with no errors.

### User Story 5 - The 2D board shows the same moments, simply (Priority: P3)

A player on the 2D board sees simplified versions: the projectile's path drawn as a short animated streak,
impacts as a painted burst, lasting effects as painted overlays on their squares.

**Independent Test**: Switch to 2D and repeat the Library and game checks.

### Edge Cases

- Several effects at once (a turn with many actions, or AI turns played quickly): effects queue or overlap
  without exceeding the budget; nothing is dropped from the game state.
- An effect whose target has gone (destroyed wall, dead wizard, moved piece): plays at the last known position.
- Reconnecting, or opening a replay mid-game: only lasting effects show; one-shot effects from before are not
  replayed.
- Low-power devices (the board already detects this, `PerformanceMonitor`): fewer particles, no camera shake,
  no extra lights, shorter lingering smoke.
- Reduced motion: no camera shake, no travel (effects appear at the target and fade), flashes softened.
- Hidden information: effects never reveal more than the game log does (for example, which trap token was real
  only shows when it is sprung).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Effects MUST be built from shared blocks (flipbook sprite, modelled part, trail, particle burst,
  light flash, camera shake, colour per school) with timing, played by one effect player.
  *Test*: unit test that an effect definition plays its blocks at their times and ends cleanly.
- **FR-002**: Every effect in the Library's Spell effects section MUST be previewable with replay, and every
  remade effect MUST be listed for review with a status (as models are), approved by Owyn before release.
  *Test*: Library e2e lists each effect and plays it without errors.
- **FR-003**: Flipbook sheets and effect meshes MUST be produced from scripts in `tools/blender/` (deterministic),
  exported through the existing pipeline (shared folder, sync, manifest) and checked by the budget script.
  *Test*: `node tools/check-models.mjs` (extended) passes.
- **FR-004**: Effects MUST be triggered by game events (the log), with structured event data where the client
  needs it (target, source, amount), never by matching log text.
  *Test*: engine tests for the event data each effect relies on.
- **FR-005**: Impacts MUST light nearby pieces with a short light flash; heavy hits (4+ damage, or a spell marked
  heavy) MUST shake the camera briefly, except with reduced motion or in low-power mode.
- **FR-006**: Lasting effects MUST follow the game state (appear when the effect starts, dissipate when it ends)
  and keep pieces in them readable.
- **FR-007**: Each effect MUST have a simplified 2D board version.
- **FR-008**: Effects MUST expose named hooks (effect start, impact, end) for sound to attach later.
- **FR-009**: Effects MUST respect reduced motion and low-power mode as described in Edge Cases.
- **FR-010**: The style guide MUST gain an Effects section: look, blocks, timings, budgets, review checklist.

*Constitution-driven*:

- Testing: each FR lists its test above; effect previews are checked in the Library e2e.
- Security: no new data storage or external integrations; flipbooks are static assets served like models (the
  site's content security policy already allows them). N/A otherwise.
- Performance: see Success Criteria.

### Key Entities

- **Effect definition**: an id (as in the Library), the game events that trigger it, its blocks with timings, its
  2D version, and whether it lasts.
- **Flipbook sheet**: a painted sprite sheet (frames in a grid, frame rate, blend mode), listed in the art
  manifest.
- **Effect mesh**: a small modelled part (rock, shard, bolt), listed in the art manifest like models.

## Success Criteria *(mandatory)*

- **SC-001**: Every effect in the Library's Spell effects section (14 today, plus any the audit adds) is remade and
  approved by Owyn.
- **SC-002**: On the reference laptop, a turn with three simultaneous big effects keeps the 3D board at 60 fps
  (p95 frame time under 20 ms); in low-power mode, at 30 fps or better.
- **SC-003**: All effect assets together stay within 3 MB (flipbooks as compressed WebP sheets; effect meshes in
  the "Everything else" model budget).
- **SC-004**: One-shot effects finish within 2 s (impact within 1 s of the cast for projectiles); the squares
  involved are readable again within 1 s of the impact.
- **SC-005**: The AI-vs-AI e2e journey runs with effects on and no console errors.

## Out of Scope

- Sound effects and music (hooks only; `wiz-war-3e3.3`).
- New spells or rules changes.
- Card art and board floors (`wiz-war-830.7`).

## Plan of Work (beads)

1. `wiz-war-txh.1` (this spec): the toolkit, the style guide's Effects section, one sample effect end to end
   (Fireball), Library review flow.
2. Then, in any order: projectiles (`.2`), area spells (`.3`), walls (`.4`), Dust Cloud/Fog/Flood (`.5`), casting
   and countering (`.6`), feedback (`.7`), the audit (`.8`).

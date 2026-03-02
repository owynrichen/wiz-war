Effect Primitives (Engine Mapping)
================================

This document defines the core Effect AST nodes used by the rules engine to
represent spells, card effects, and board interactions. Each effect is a JSON
object with a `type` field and node-specific parameters. Effects are pushed to
the `ResolutionStack` when created and resolved in LIFO order after checking
for interrupts/counters.

Guiding principles
- Effects are declarative, side-effect free descriptions of intent; the
  resolver implements semantics.
- Card text is authoritative; the canonical AST is an interpretation used by the
  engine to implement card behavior, not a verbatim transcription.
- Durative effects become entries in GameState.effectPool with expiration
  conditions.

Core node types
- `Move` -- move an entity to a target tile or relative offset.
  Example: { "type": "Move", "entityId": "w1", "to": { "x": 3, "y": 2 } }

- `Damage` -- deal N damage to one or more targets.
  Example: { "type": "Damage", "amount": 3, "targets": ["w2"] }

- `Teleport` -- move an entity ignoring normal movement rules.
  Example: { "type": "Teleport", "entityId": "w1", "to": "tile:home_p1" }

- `Spawn` -- create an entity (minion/totem) on a tile with attributes.
  Example: { "type": "Spawn", "entityType": "totem", "owner": "p1", "tile": "t12", "attrs": {"life":2} }

- `ModifyAttribute` -- adjust an attribute (life, energy, shield) by delta.
  Example: { "type": "ModifyAttribute", "entityId": "w2", "attribute": "life", "delta": -2 }

- `ApplyStatus` -- attach a status effect (shielded, stunned) with optional duration.
  Example: { "type": "ApplyStatus", "entityId": "w1", "status": "shielded", "duration": 1 }

- `Conditional` -- runs `then` or `else` subeffects depending on predicate.
  Example: { "type": "Conditional", "predicate": {"hasStatus":"shielded","entity":"w2"}, "then": [...], "else": [...] }

- `Composite` -- sequence of child effects resolved in order.
  Example: { "type": "Composite", "effects": [ {...}, {...} ] }

- `Duration` -- wrapper that makes a child effect persistent until expiration.
  Example: { "type": "Duration", "expiresOn": {"turns": 2}, "effect": {...} }

- `Interrupt` / `Counter` -- special markers used when players declare responses.
  They wrap an effect and carry metadata (owner, priority, cancelOnResolve).
  Example: { "type": "Interrupt", "owner": "p2", "priority": 10, "effect": {...}, "cancelOnResolve": true }

- `Shuffle` / `Draw` / `Discard` -- deck operations.
  Example shuffle: { "type": "Shuffle", "deckId": "magic", "seeded": true }

Resolution model (pseudocode)
- When a player performs an action that creates effects, the engine:
  1. Validates action preconditions.
  2. Constructs one or more Effect nodes and pushes them (or a Composite) to the
     ResolutionStack with metadata {owner, sourceActionId, timestamp}.
  3. Opens a response window: other players may register `Interrupt`/`Counter`
     effects referencing the top-of-stack item.
  4. After response window closes, pop the top effect and resolve it:
     - If the popped item is an `Interrupt` with `cancelOnResolve=true`, apply
       it and mark the linked original effect as canceled if applicable.
     - Resolving an effect may create additional effects (pushed to the stack).
  5. Repeat until stack empty.

Tie-break & priority rules
- Each Interrupt/Counter has (ownerPriority, timestamp) keys. By default the
  engine orders by ownerPriority (attacking player has highest by default),
  then by timestamp. The engine exposes a configurable tie-break policy used
  when the rulebook is ambiguous.

Mapping card text → AST
- Create a best-effort AST that captures intent (damage, movement, duration).
- Do not store verbatim OCR extracts in public fields; keep them in
  `sources/` and use a derived, canonicalEffectText string describing the
  effect in engine terms.

Next: concrete examples will be added as cards are verified and canonicalized.

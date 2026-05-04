Ambiguities & Proposed Defaults
================================

This document collects ambiguous rule points encountered during extraction and
canonicalization and proposes engine defaults. Flagged items should be
reviewed with the legal/FAQ or game designers before public publication.

1) Interrupt tie-breaks
- Ambiguity: The rulebook describes priority but some cases are unresolved
  when multiple players declare interrupts simultaneously.
- Proposed default: order interrupts by (ownerPriority desc, timestamp asc),
  where ownerPriority is: acting player > active player allies > others. Expose
  `engineConfig.interruptTiePolicy` so alternate behaviors can be tested.

2) Movement collisions
- Ambiguity: simultaneous movement into one tile — should players push, share,
  or block? Some examples differ by expansion.
- Proposed default: if multiple entities move into same tile at same resolution
  step, reject moves that would exceed tile capacity (default 1) and instead
  attempt to push according to order of resolution; document as configurable.

3) Durative effect stacking
- Ambiguity: stacking of shields and other duration effects (do they stack
  additively or replace?)
- Proposed default: effects with explicitly numeric stacking stack additively;
  otherwise later effects replace earlier ones of the same source/type.

4) Card text precedence
- Ambiguity: conflicting interpretations of a card vs general rule.
- Default: card text overrides general rules (Golden Rule). If card is vague,
  use engine heuristics and flag in `ambiguities.md` for human review.

Next: update this file as more edge-cases are canonicalized.

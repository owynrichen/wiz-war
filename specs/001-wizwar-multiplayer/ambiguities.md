Ambiguities, Interpretations & v1 Simplifications
=================================================

This document records rule points that needed an interpretation, and the
simplifications made in v1. Every item should be reviewed against the
rulebook/FAQ before public release.

## Resolved by the rulebook / FAQ

1. **Counter priority:** when several players want to respond, they are asked in
   turn order starting with the active player (FAQ v1.1). A player who plays a
   counter may respond again after it resolves (rulebook p.15).
2. **Movement collisions:** turns are sequential, and wizards may share
   squares, so there are no simultaneous moves. The exception is Big Man Form,
   which pushes wizards ahead of him and blocks entry to his square.
3. **Stacking:** each Shield adds its reduction to one source. The reduction
   carries across multiple hits from the same source, such as a Lightning Bolt
   passing through twice (FAQ). Only one transformation is allowed at a time; a
   new one ends the previous one.
4. **Golden Rule:** card text overrides the general rules.
5. **Adjacency:** squares are adjacent only if they share a border line, never
   diagonally (FAQ errata).
6. **Wall of Fire** blocks line of sight (FAQ).
7. **Forced movement** (Featherweight, Waterbolt knockback) cannot open doors
   (FAQ).
8. **Mist Body** can't be attacked and takes no damage from attacks, but
   non-attack effects still harm it (FAQ). It passes through doors and objects,
   but not walls or stone blocks (errata).
9. **Victory points for kills** are only scored when the killing damage comes
   from an attack. Kills by Wall of Fire, Destroy Wall, Booby Trap, and similar
   effects score nothing (FAQ).
10. **Magic stones** are destroyed only if the carrier actually loses life to
    fire damage (FAQ).

## Interpretations

- **Board layout:** each player gets the sector of their randomly assigned
  colour, in a random orientation.
  - 2 players: two sectors side by side.
  - 3 players: an L shape.
  - 4 players: a 2×2 square.
- **Wrap-around and portals:** leaving an open side re-enters at the far end of
  the same row or column; both border lines must be open.
  - The 3-player L layout uses the rulebook's 4 portal markers, as two pairs:
    - the inner openings facing the missing quadrant connect to each other
      (purple);
    - the two outer openings that would otherwise lead into the missing
      quadrant connect to each other (orange).
  - Movement, line of sight, Lightning Bolts, knockback, Windrider, and
    Featherweight continue in the new direction after passing through a portal.
- **Range icons:** cards showing two range icons (e.g. "caster" + "LOS" on
  forms) are treated as "target yourself" in v1, because there are no
  creatures in the base game.
- **Booby Trap:** there are 4 tokens, 1 real trap and 3 blanks. The caster
  chooses 4 empty, non-home squares, then which token is the real trap.
- **Fire Darts:** the caster may aim every dart at one target, or split them.
  Darts are aimed as the spell is cast, before anyone responds, so each
  targeted wizard may counter. Each dart is a separate damage source, so a
  Shield only reduces one dart per wizard.
- **Waterbolt:** the options are full damage, full knockback, or a split with
  knockback directed away from the caster.
- **Featherweight:** the wizard is pushed away from the attacker, never back
  toward them.
  - Where only one way is open, it continues automatically.
  - At an intersection, the wizard chooses the direction.
  - If it can't move any further, the remaining damage is suffered normally and
    still counts as the attacker's.
- **Big Man pushes:** a wizard in the square a Big Man enters is pushed onward
  or to the side (never back). If there's more than one way, the pushed wizard
  chooses.
- **Fool's Gold:** the caster chooses where to place the real treasure, which
  can be any other square of their home sector.
- **Holding doors open:** follows the FAQ. During your turn you may hold open
  any door you could open, at no movement cost: a door in your home sector, or
  one unlocked this turn by Pick Lock or Master Key.
  - It stays open for everyone, and doesn't block line of sight, until the
    start of your next turn.
  - It swings shut and locks as soon as you're no longer beside it, or are
    killed.
- **Shield** can respond to any damaging frame aimed at you, including area
  attacks and punches. **Full Shield, Backlash and Null Powder** require a
  spell that targets you directly.
- **Wall of Earth** has two uses, per the FAQ:
  - On a border line that blocks the attack's line of sight to its target: the
    attack is canceled.
  - On a border line in the path of movement the attack causes (a Lightning
    Bolt's path, Waterbolt knockback): the wall stands while that attack
    resolves, so the bolt bounces back and the knockback stops. Then it
    collapses.

## Card data verification (wiz-war-yiw.10)

All cards flagged during transcription were re-checked against the scans:

- **Range icons:** the crosshair icon means "anywhere". Thought Steal, Full
  Shield, Lightning Bolt, and Absorb Spell all show it. The hand and
  curved-arrow icon on Pick Lock means "adjacent".
- **Dual range icons** (caster + LOS on forms, Adrenaline, Mad Dash, Strength):
  the card can target yourself or a creature you control in LOS. With no
  creatures in the base game, the forms target the caster. Adrenaline may
  target any wizard in LOS, as its text says.
- **Dual type icons** (neutral + counter: Flood, Wall of Fire, Pain Link,
  Teleport, Gnome Form, and Invisible): these can be cast normally, or as a
  counter when the card text allows. Stretch (neutral + attack) counts as an
  attack only in its punch mode.
- **Line of sight differs from the range icon** for two cards. Stone Spikes
  targets the caster, but each spike is thrown at a target in LOS. Every
  Stretch mode reaches a target in LOS. Both now count as LOS effects for
  Homunculus, Wall of Earth, and Null Powder.
- **Mis-filed scans:**
  - The Featherweight scan in the Mentalism folder has the Mutation (wolf)
    seal, so Mutation has 2 copies.
  - Absorb Spell's seal is covered by a handwritten "HAND" mark on the scan. It
    is assigned to Mentalism, which restores 24 cards to both Mentalism and
    Mutation. This is an inference and should be confirmed against a physical
    copy.
- "Powerthirst" image files hold the card **Powerthrust**. The card name is used.

## Astral Projection

Astral Projection works as a modifier on another spell: discard it to cast the
spell from an empty square within 3 (orthogonal distance, ignoring walls). The
caster doesn't move.

To keep the option list small, only targets that can't be reached from the
caster's own square are offered. Cards with "anywhere" range gain nothing, so
they get no astral options.

## v1 simplifications (deferred)

- **Strength** includes the tear-away attack. The FAQ's "(creature you
  control)" targets don't apply, since the base game has no creatures.
- **Rotate Sector:** rotating a sector repairs damaged walls on its border and
  destroys created walls that straddle it. Portals don't move because they are
  implicit in wrap-around.
- **Optional rules** are match settings: Uncluttered Minds, Deadly Treasures,
  Heavy Items, Permanent Creations, Treasure Hunters, Giant Book of Spells (all
  six base schools), and Extended Play (3–4 victory points). Custom Spellbook
  is deferred with Black Cantrip (wiz-war-pjh.2).
- **Expansions** (Bestial Forces, Malefic Curses), Black Cantrip, and
  creatures/totems are not included.

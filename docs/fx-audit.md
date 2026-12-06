# Spell effects audit (wiz-war-txh.8, 2026-11-28)

**What has an effect today** (`fxFor` in `packages/client/src/Board3D.tsx`):
- **13 cards have a dedicated cast effect:**
  - Fireball (sprite art);
  - Waterbolt and Fire Darts (bolts);
  - Lightning Bolt;
  - Psychic Storm (ring);
  - Wall of Earth, Create Wall, Destroy Wall and Wallivore (Erupt);
  - Wall of Fire, Dust Cloud, Fog and Flood (a ring on cast, then a lasting effect).
- **Every other spell** gets the generic school ring. Alchemy and Cantrip have no ring colour, so they fall back to gold.
- **Items, traps and other events get no effect at all:** `use`, `throw`, `stun`, `heal`, `transform`, `evade`, `block`, `pickup` and trap triggers.
- **Damage and death** show only a damage number and a red pillar.

The biggest gap is generic handling for item use, throws, traps, stun and heal (txh.7): one change that covers about 17 items and Booby Trap.

## Proposals by task

**txh.2 Projectiles**
- Zot!: a spark dart.
- Ka-Bong!: a mallet arcs onto the target, with a star burst.
- Mental Force: a shock wave.
- Powerthrust: a force lance with a push.
- Brain Burn: a beam to the head.
- Acid Bath: a lobbed flask and a splash.
- Large Rock, Boomstone and Handful of Tacks: thrown arcs.
- Yoink!: a tether pulls the item back.
- Thought Steal: card glyphs stream to the caster.
- Upgrades: a splash for Waterbolt, ember trails for Fire Darts.

**txh.3 Area spells**
- Psychic Storm: a vortex.
- Globe of Pain: a thorned sphere.
- Gravity: a crushing lens.
- Rotate Sector: the sector itself lifts, turns and settles on both boards (a crossfade under reduced motion), with
  a glowing outline, dust, a shake and a stone grind (txh.10).
- Stone Spikes: spikes thrust up.
- Disease: a spore aura.
- Slow Death: dark motes.
- Pain Link: a lasting link between the two wizards.
- Share Life: life flowing from the target to the caster.
- Wall of Fire: flames sweep along the edge as it's cast.

**txh.4 Walls and board pieces**
- Create Door: the door shimmers in.
- Seal Door: runes seal across the door.
- Pick Lock and Master Key: an unlock sparkle.
- Pass Through Wall: the wizard ripples through the wall.
- Stone Block: the block slams down.
- Rosebush and Thornbush: vines burst up.
- Glue: a sticky splat.
- Booby Trap: a rune when it's set, a burst when it's sprung.
- Universal Solvent: drips as it dissolves.

**txh.5 Auras and movement**
- Dust Cloud, Fog and Flood: animate in, instead of the ring.
- Mist Body: a mist aura.
- Windrider: wind streaks.
- Invisible: a refraction outline.
- Astral Projection: a ghost double.
- Around the Corner: a curved path.
- Mad Dash: speed lines.
- Fire Cloak: flames around the wizard.

**txh.6 Casting and countering**
- Shield: a hemisphere.
- Full Shield: a bubble.
- Ward: a rune circle.
- Negate Neutral: the spell shatters.
- Absorb Spell: the spell spirals into the caster's hand.
- Backlash: the spell reflects back.
- Anti-Anti: a double shatter.
- Fool's Gold: a coin burst.
- Featherweight: feathers.
- Dispel: the target effect unravels.
- Shatter: the item bursts into shards.
- Add: power motes merge.
- Meditate: a calm aura.
- Every cast: a school-coloured hand glow and rune circle, plus colours for Alchemy and Cantrip.

**txh.7 Feedback**
- Teleport: an implode, then a burst at the destination.
- Swap: twin flashes with an exchange arc.
- Heave-Ho: a throw arc.
- Drop Object: the item bounces loose.
- Stone Dead: a petrify crawl.
- Forms: a morph burst themed per form.
- Mutation buffs: a short pulse.
- Lifestone and heal: sparkles and "+N".
- Bloodshard: drain motes.
- The stones: a gem pulse.
- Null Powder: a puff.
- Homunculus: forms from a vial.
- Wizardblade: a slash arc.
- Stun: circling stars.
- Evade and block: a deflect flash.

Keep `EFFECTS` in `libraryData.ts` in step with `fxFor`.

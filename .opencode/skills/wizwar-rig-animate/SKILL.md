---
name: wizwar-rig-animate
description: Rig and animate Wiz-War wizards and transformed forms (all clips from data/art/clips.json, exact names and timings, in place), plus prop animations for doors, traps, treasures, portals and board objects, in Blender via blendermcp.
---

# Rigging and animating

Load `wizwar-blender-conventions` first.

## Clips

The required list is `data/art/clips.json` (`clips`, minus `optional`). Read it each time; don't copy it from memory. Every wizard and form (Big Man, Golem, Werewolf, Slime, Gnome, Mist) must carry every required clip, or `tools/check-models.mjs` rejects the model. The meaning of each clip is in `docs/3d-style-guide.md` ("Wizard and form animations").

- One Blender action per clip, named exactly as the clip id (`walk-carrying`, not `WalkCarrying`). Push each to an NLA track so the glTF exporter writes it.
- Timing at 30 fps: one-shots 0.6–0.9 s (18–27 frames); `stunned` and `victory` 1.6 s (48); `death` 2.2 s (66, holds its last pose); loops (`idle`, `walk`, `walk-carrying`, `stunned`, `hold-door`, `maintain`) have identical first and last poses.
- No root motion: animate in place. One `walk` cycle covers one square at 3.5 squares per second (~0.29 s, about 9 frames).
- The game blends clips over 0.2 s, so start and end near a neutral pose (except loops and `death`).
- Optional clips can be skipped; the client falls back (`kick` → `punch` → `cast-target` → `cast` → `idle`, and so on, see `packages/client/src/animation.ts`).
- Held props (wizard kit `prop-*` parts): a clip that should look different with a prop gets an extra action `<clip>@<prop>` (`weapon-attack@staff`). The client plays it when that prop is shown, and the plain clip otherwise. A rigid prop on a hand bone turns with the arm, so `tools/blender/wizard.py` keeps staffs, lanterns and flames upright by counter-rotating the hand, and generates `@prop` versions of every clip that lifts the holding arm more than 35°.

## Rig

- One shared humanoid armature for wizards, Big Man, Gnome and Werewolf (scale bones per form). Golem uses the same bone names so clips retarget. Slime and Mist can use a simpler rig, but still need every clip, as squash/stretch or drift.
- Keep it simple: root (at the base, never moved by clips), hips, spine, neck, head, hat, arms, hands, legs. Under ~40 bones. Automatic weights, then fix shoulders and hat.
- Carried treasure attaches to a `back` bone (~0.2 squares).
- Mist: translucent material (alpha blend), no hard edges.

Verify each clip by scrubbing with `get_screenshot_of_area_as_image` at a few frames, and list the actions to compare against `clips.json`.

## Prop animations

Name actions exactly:

- Doors: `open` (swing on the hinge), `close`, `seal` (chains wrap, purple runes ignite and stay lit).
- Traps (`trap-<card>`): `appear` (rises or unfolds from its token), `trigger` (spikes snap up, token flips), `vanish` (dissolves or crumbles back, token sinks).
- Treasures: drop (bounce and settle), pick-up (lift and shrink onto the carrier).
- Portals: `idle` (swirl), `travel` (flash).
- Board objects: grow in when created; wither, crumble or blow away when destroyed.
- Wall of Fire: looping flame sheets.

Before adding prop clip names that the client doesn't use yet, check the client code for the names it expects and ask the user if they differ.

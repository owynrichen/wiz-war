# Audio engine (wiz-war-nzy.1)

`packages/client/src/audio/`:

- `index.ts` — the always-loaded facade (a few hundred bytes): `installAudio()` (main.tsx) waits for the first
  pointer/key/touch gesture, creates and resumes the one `AudioContext` inside it (autoplay policy), then imports
  `engine.ts`. Exposes `play(id, { at, volume, rate, bus })`, `music.play(track, { fade, loop })` / `music.stop()`,
  `setListener(listener)` (camera, for positional sound), `setTimeScale(s)` (replay slow motion), `muteAll(on)` and
  the `useSound()` hook. Calls before unlock are dropped, except the wanted music track. Automation
  (`navigator.webdriver`) and `?audio=off` start muted.
- `engine.ts` (lazy chunk) — sound loading (fetched and decoded once, cached; Opus `.webm` preferred, AAC `.m4a`
  fallback, chosen with `canPlayType`), SFX sprite sheets (one file plus an offsets JSON), positional board sounds
  (`StereoPannerNode` + gain), voice lines (bus `voice`) that duck music and ambience, streamed music
  (`HTMLAudioElement` → `MediaElementSource`, looping, crossfaded), suspend/resume on page visibility. A failed load
  logs `warn('wizwar.client.asset.failed')` once with `wizwar.asset.kind = audio` and stays silent.
- `mixer.ts` — buses master, music, sfx, voice, ambience; gain = volume × not muted; music and ambience pass through a
  duck stage (`DUCK_LEVEL`).
- `spatial.ts` — pan and gain from a board position relative to the camera (`listenerFromMatrix(camera.matrixWorld.elements)`).
- `audioSettings.ts` — reads `audio.<bus>` (0..1) and `audio.<bus>Muted` from the settings store; defaults until it
  is wired (`setSettingsSource`).

Reduced motion does not change audio.

## Assets

`data/audio/sounds.json` lists sprite sheets (`bus`, `files` by format, `offsets`) and music tracks. Files live in
`assets/audio/`. Each has a manifest entry (`kind: 'audio'`, `audio`, `source`, `licence`, `status`, `approval`)
written by `npm run art:manifest`. `node tools/check-audio.mjs` (CI) checks files, offsets, manifest entries,
formats (real sounds need both Opus and AAC) and budgets (512 KB per sheet, 3 MB per track, 20 MB total).

`assets/audio/placeholder-sfx.*` is a PLACEHOLDER (two generated sine blips, `tools/make-audio-placeholder.mjs`) to
exercise the pipeline; the dev-only "Audio test" row on `?ui=gallery` plays it on each bus.

## Sound effects (wiz-war-nzy.2)

- **Pipeline:** `node tools/audio-process.mjs [fetch|raw|build|review]` (deterministic). Recipes are in
  `tools/audio/sfx-batch1.mjs`: each sprite mixes Kenney CC0 files (`raw/kenney/` on the share) and procedural
  ffmpeg sources. `build` masters each sprite (silence trim, fades, a light shared room reverb from a generated
  impulse, loudness to the recipe's target — about -18 LUFS for UI, -22 for footsteps, -11 to -13 for impacts — and
  a -2 dBFS limiter), packs the sheets (mono for positional board and magic sounds, stereo for UI, cards and
  stingers) and encodes Opus `.webm` and AAC `.m4a` plus the offsets JSON (`loops` lists the loopable sprites), then
  writes `data/audio/sounds.json` with each sheet's licence and sources. `review` writes a listening page to
  `review/audio/batch1/index.html` on the share. ffmpeg is the `ffmpeg-static` dev dependency. Afterwards:
  `npm run art:manifest` and `node tools/check-audio.mjs`.
- **Playing:** `packages/client/src/sfx.ts`. `sfx(base)` picks one of the numbered variations with a slight pitch
  nudge; `useGameSounds(view, me)` (Game.tsx) plays log events (cards, dice, doors, walls, hit, heal, death, stun,
  cast swells by school, turn start, win and lose) and footsteps; `useTimerWarning`; projectile whoosh, travel loop
  and impact are timed on the effects' own timelines (`useFlight` in FxProjectiles.tsx, the Fireball, Fx2D). The UI
  kit plays click, hover, open, close, toast and error. `play` takes `delay` and `loop` (seconds).
- **Review:** `?ui=gallery` → Sounds, the Library's Sounds section and effect panels.

### Stable Audio Open

The magical and organic sounds (cast swells, heal, death, stun, the projectile whooshes, loops and impacts, the
turn-start and toast chimes, the win and lose stingers, the wall thud) can come from Stable Audio Open 1.0 in
ComfyUI on the art PC (`checkpoints/stable-audio-open-1.0.safetensors`, `text_encoders/t5-base.safetensors` loaded
as `stable_audio`; Stability AI Community License — fine for a game that is never monetised). Mundane sounds (UI
clicks, cards, dice, footsteps, doors) stay Kenney CC0.

1. `node tools/audio/stable-audio.mjs [id ...]` fills `tools/comfy/workflows/stable-audio-sfx.api.json` with each
   prompt in `tools/audio/sfx-sa.mjs` and three fixed seeds, one job at a time (waits for an idle queue, pauses
   between jobs), into `audio/raw/stable-audio/<id>/<seed>.flac` (+ `.json` with the settings) on the share.
2. `node tools/audio/sa-pick.mjs` scores the candidates (clipping, onset, envelope, loop steadiness) and writes the
   default `PICKS` into `sfx-sa.mjs`. Edit `PICKS` by hand to choose another seed, or delete an entry to keep the
   batch-1 recipe.
3. `node tools/audio-process.mjs` swaps the picks into the sheets (the padded tail is trimmed at -50 dB; loops take
   1.2 s from the middle and crossfade the end into the start), and `node tools/audio-process.mjs sa-review` writes
   `review/audio/batch1-sa/index.html` on the share: every candidate beside the batch-1 version.

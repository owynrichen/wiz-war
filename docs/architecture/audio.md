# Audio engine (wiz-war-nzy.1)

Last reviewed: 2026-12-20

`packages/client/src/audio/`:

- `index.ts` — the always-loaded facade (a few hundred bytes): `installAudio()` (main.tsx) waits for the first
  pointer/key/touch gesture, creates and resumes the one `AudioContext` inside it (autoplay policy), then imports
  `engine.ts`. Exposes `play(id, { at, volume, rate, bus })`, `music.play(track, { fade, loop })` / `music.stop()`,
  `setListener(listener)` (camera, for positional sound), `setTimeScale(s)` (replay slow motion), `muteAll(on)` and
  the `useSound()` hook. Calls before unlock are dropped, except the wanted music track. Automation
  (`navigator.webdriver`) and `?audio=off` start muted; `?audio=on` plays under automation too and exposes
  `window.__wizwarAudio` (`musicTime`, `seekMusic`) for the `audio` e2e suite.
- **Cache versioning** (wiz-war-kga7): every sound URL goes through `assetUrl`, which adds `?v=<hash>` from the art
  manifest (the webm and m4a of a clip share it); the server sends such URLs `public, max-age=31536000, immutable`
  (`cacheControl` in `server.ts`, the same rule as models), and untagged ones `no-cache`. Voice-line files carry their
  hash in the name. The service worker does not precache audio.
- `engine.ts` (lazy chunk) — sound loading (fetched and decoded once, cached; Opus `.webm` preferred, AAC `.m4a`
  fallback, chosen with `canPlayType`; streamed music and beds on Apple WebKit take `.m4a` only, see below), SFX sprite sheets (one file plus an offsets JSON), positional board sounds
  (`StereoPannerNode` + gain), voice lines (bus `voice`) that duck music and ambience, streamed music
  (`HTMLAudioElement` → `MediaElementSource`, looping, crossfaded), suspend/resume on page visibility (unless the Audio setting `audio.muteHidden` is off). A failed load
  logs `warn('wizwar.client.asset.failed')` once with `wizwar.asset.kind = audio` and stays silent.
- **Music watchdog (wiz-war-7pa):** while music or a bed is wanted, `engine.check()` runs every 2 s and asks
  `musicAction()` what each streamed track needs: a suspended or iOS-`interrupted` context is resumed, a paused track
  (or a looping one that ended) is played again, and a media error or a playhead stuck for 8 s rebuilds the track
  (`warn('wizwar.client.audio.restart')`). A looping track that fires `ended` (a loop the browser didn't honour) goes
  round again; an ended stinger stays done; a page hidden with "mute when hidden" is left quiet. The context's
  `statechange` also resumes it straight away. Rebuilds back off (4 s after the first, doubling to at most 60 s;
  a minute without one resets it), and the restart log carries `wizwar.audio.restarts`.
- **Slider gains and iOS (wiz-war-ki2u):** every source already reaches the destination through the bus `GainNode`s
  (iOS ignores `HTMLMediaElement.volume`, so nothing sets it). Slider changes are anchored with
  `cancelScheduledValues` + `setValueAtTime` + `setTargetAtTime` and a timer then writes the exact value, because
  WebKit can leave a bare `setTargetAtTime` unapplied. The watchdog no longer counts a frozen playhead as stuck while
  the context isn't `running`, and the restart log carries the context state, `readyState`, paused and time.
  **iOS bypass (wiz-war-ki2u):** Apple WebKit plays WebM with its own renderer, which has no audio tap, so a
  `MediaElementSource` on a `.webm` element gets nothing and the element plays straight to the speaker past every
  gain (music at full volume, sliders dead). `pickStream` streams `.m4a` there (AVPlayer, tapped) and plays nothing
  rather than a WebM. Decoded sounds (SFX, voice lines) aren't affected.
  **Debug readout:** `?audiodebug=1` opens a phone-sized panel (pinned top, one line per item, a Copy button) in
  Settings → Audio: context state and rate, each bus gain next to the last slider value the engine received, and each
  streamed source with its format, context, routing, play state and the peak level it puts into the graph (an
  analyser before any gain: 0 while playing means it bypasses the graph). It logs `[wizwar.audio.gains]` on each change; `window.__wizwarAudio.gains()` (with `?audio=on`) feeds the e2e.
- **Autoplay policy (wiz-war-dom):** a `play()` refused with `NotAllowedError` (iOS Safari without a fresh user
  gesture) isn't a failed asset and isn't retried: the engine logs `wizwar.client.audio.blocked` once, the watchdog
  leaves every track alone (`musicAction(..., blocked)` is `ok`), and the next `pointerdown`, `touchend` or `keydown`
  resumes the context and plays the paused music and beds once.
- **Default levels (wiz-war-gvg):** master 0.8, music 0.8, sfx 1, voice 1, ambience 0.6 (the room tone bed at 0.6 on
  top). Settings version 3 moves a saved music or ambience volume still at the old default (1) to the new one.
- `mixer.ts` — buses master, music, sfx, voice, ambience; gain = volume × not muted; music and ambience pass through a
  duck stage (`DUCK_LEVEL`).
- `spatial.ts` — pan and gain from a board position relative to the camera (`listenerFromMatrix(camera.matrixWorld.elements)`).
- `audioSettings.ts` — reads `audio.<bus>` (0..1) and `audio.<bus>Muted` from the settings store
  ([settings.md](settings.md)); defaults until `main.tsx` wires it (`setSettingsSource`).

Reduced motion does not change audio.

## Assets

The whole generation and processing pipeline, with the other asset kinds, is summarised in
[asset-pipeline.md](asset-pipeline.md). Sequences for replay slow motion and music tension:
[sequences.md](sequences.md#instant-replay-with-slow-motion-and-audio-time-scale),
[sequences.md](sequences.md#music-tension).

`data/audio/sounds.json` lists sprite sheets (`bus`, `files` by format, `offsets`) and music tracks. Files live in
`assets/audio/`. Each has a manifest entry (`kind: 'audio'`, `audio`, `source`, `licence`, `status`, `approval`)
written by `npm run art:manifest`. `node tools/check-audio.mjs` (CI) checks files, offsets, manifest entries,
formats (real sounds need both Opus and AAC) and budgets (512 KB per sheet, 3 MB per track, 24 MB total).

The volume sliders' test buttons and the dev-only "Audio test" row on `?ui=gallery` play `ui-click-1` (or
`turn-start` for music and ambience) on each bus. (The old generated `placeholder-sfx` sheet was retired in wiz-war-3ku.)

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

### Natural pass (wiz-war-nzy.8)

Owyn found the Fireball, water and lightning sounds (whoosh, travel loop, impact) "too computery". `NATURAL` in
`tools/audio/sfx-sa.mjs` prompts them as recorded foley and field recordings (a torch swung through the air, a
campfire, a wave crash, a real thunder crack, static discharge) with a strong negative prompt (synth, electronic,
sci-fi, laser, 8-bit, digital, video game), on their own seeds (4404, 5505, 6606) beside batch 1's:
`node tools/audio/stable-audio.mjs --set natural`, `node tools/audio/sa-pick.mjs natural` (updates just those
PICKS), `node tools/audio-process.mjs build`, and `node tools/audio-process.mjs natural-review` for
`review/audio/natural/index.html` (each candidate beside the sound it replaces). CC0 field recordings were not
layered: Kenney has none, Freesound needs a login, and the Sonniss GDC bundles are tens of GB of royalty-free (not
CC0) audio, so they are left for a later pass if the generated ones aren't natural enough.

`build` now always re-mixes from the current recipes and picks first (a stale mix from an earlier `raw` had kept the
dropped Stable Audio death).

## Sound effects batch 2 (wiz-war-nzy.6)

`tools/audio/sfx-batch2.mjs`: four more sheets. `sfx-spells` (shields, counters, boost, meditate, area spells) and
`sfx-effects` (clouds, movement, teleport, swap, transform, portals, walls, goo, mentalism and item effects) are
Stable Audio prompted as recorded foley with the natural pass's negative prompt (seeds 7707, 8808, 9909:
`node tools/audio/stable-audio.mjs --set batch2`, then `node tools/audio/sa-pick.mjs batch2`, which writes
`tools/audio/sfx-batch2-picks.json`; edit it to choose another seed). `sfx-objects` is Kenney CC0 (punch, treasure
picked up, dropped and scored, item use, traps set and sprung, doors sealed and created, lock picked, blade, tacks,
shatter, bonk, snatch, fool's gold). `sfx-ambience` (bus `ambience`) holds 4 s crossfaded loops for the lasting
effects: fog, flood, wall of fire and disease flies. All mono and positional. The build only includes batch 2 once its
picks file exists. Review page: `node tools/audio-process.mjs batch2-review` → `review/audio/batch2/index.html`.

Playing (`packages/client/src/sfx.ts`): `EFFECT_SOUND` gives each spell effect (`spellCues`, the same cues the 2D and
3D effects use) a sound at its anchor on the board, just after the cast swell; `soundsFor` adds the event sounds
(treasure pick-up, drop, and score when dropped on your own home base; traps; punch; evade; transform; teleport at
both ends; fizzle; item use; magic stones shattering); `useLastingLoops(view)` plays each lasting effect's loop quietly
at its target, in overlapping 8 s chunks so the engine needs nothing new. The Library lists every new sound in the
Sounds section, and the effect panels play their sound.

Hexcraft (wiz-war-pjh.1.16) adds `hex-place` and `hex-trigger` to `sfx-effects`, prompted the same way (chalk on
stone and a settling hum; a gasp of wind, a knock and a glassy ring), seeds in `sfx-batch2-picks.json`. Review page:
`review/audio/hexcraft/index.html` on the share.

Malefic Curses (wiz-war-pjh.1.18) adds the sheet `sfx-curses` (`CURSES` in `sfx-batch2.mjs`): the cast swells for
Hexcraft, Chaos and Necromancy, and `prismatic`, `chaos-burst`, `bones`, `skull-scream`, `ghost` and `life-drain`, which
`CARD_SOUND` plays just after the swell for the spells that use them. Review page:
`review/audio/malefic-curses/index.html`.

Mythology (wiz-war-pjh.1.21) adds the sheet `sfx-creatures` (`CREATURES` in `sfx-batch2.mjs`; the total budget
went to 24 MB for it, Owyn 2026-12-13): the school's cast swell `cast-mythology`, each creature's `<kind>-summon`,
`-attack`, `-hit` and `-death` (played by `soundsFor` on `summon`, `creatureAttack`, `creatureDamage` and
`creatureDeath`, the kind from the event or the creature in view; kinds without sounds stay silent), `relic-pickup`
(picking up a relic), `hammer-throw` (using Thor's Hammer) and `sandals-whoosh` (Hermes' Sandals' extra move). The
Astrolabe's reroll plays the die's tumble and then `astrolabe-reroll`, its gears whirring into a chime (a `die` event
with `rerolled`, wiz-war-ca86). Review page: `review/art/mythology/sounds.html`.

Classic Grimoire (wiz-war-420k.11) adds the sheet `sfx-grimoire` (`GRIMOIRE` in `sfx-batch2.mjs`, listed in `SOUNDS`
under its own Library group): the school's swell `cast-grimoire`, then each card's own sound. The cards with a bespoke
effect (wiz-war-420k.18) play it through `EFFECT_SOUND`, where and when the effect lands, so the ones that act when they
resolve sound then (`lair-whoosh` on Trade Lairs, `seam-slam` and `portal-chime` on the seams closing and opening, `rotate`
on Swap Sectors) and the rest at the cast (`wave-crash`, `shadow-hiss`, `lock-clank`, `chain-rattle`, `mirror-chime`,
`ugly-shriek`, `power-run`, Teleport Foe `teleport`); Shrink (`shrink-zip`) and Heal (`heal`) keep `CARD_SOUND`. Each
plays once. Throwing the Dagger plays `dagger-throw`. Review
page: `review/art/grimoire/sounds.html`.

Totem and Draconic (wiz-war-pjh.1.23, pjh.1.24) add the sheet `sfx-bestial` (`BESTIAL` in `sfx-batch2.mjs`): the
schools' swells `cast-totem` and `cast-draconic`, the Totem Spirit's and Drake's `<kind>-summon`, `-attack`, `-hit` and
`-death` (`VOICED` in `sfx.ts`), `spirit-appear` when a Spirit card is cast, and the cards' own cues through
`CARD_SOUND` (`feral-strike`, `primal-scream`, `ancestors-wrath`, `flame-breath`, `dragon-bite`, `talon-rake`,
`tail-slap`, `wing-strike`). Tail Slap's sprite is the Winged Strike set's seed 7707 (Owyn's pick). Review pages:
`review/art/totem/sounds.html` and `review/art/draconic/sounds.html`.

Player-made cards (specs/016-workshop-improvements WS-2) pick their sounds by id from the library: a cast sound from
`CAST_SOUNDS` (`castSound` plays it instead of the school's swell) and an impact sound from `IMPACT_SOUNDS` or `none`
(`effectCues` plays it where the effect lands, or nothing). The lists live in the engine (`custom/fx.ts`), so packs carry
ids only; `cardFx.test.ts` checks each is in `SOUNDS`.

The big die (wiz-war-v0yq, [dice.md](dice.md)) adds the sheet `sfx-dice` (`die-tumble`), its own sheet so the
approved sheets are untouched while it is in review. `soundsFor` plays it for every `die` event. The Stable Audio
version was turned down (wiz-war-bw5m); it is now real recordings of dice shaken in a hand or cup and thrown onto a
wooden table: `tools/audio/sfx-dice.mjs` lists five candidates built from CC0 Freesound recordings (each source's
title, author, URL and licence, trims and delays; about 1 s of shake, then the table hit and tumble), and
`tools/audio/sfx-dice-pick.json` names the one in the sheet. `node tools/audio-process.mjs fetch-freesound` downloads
the high-quality previews into `audio/raw/freesound/` on the share (the originals need a login), `build` masters the
pick like the others (-14 LUFS, mono) and writes each source's credit into the sheet's licence (so the manifest and
`tools/credits.mjs` credit the recordists), and `dice-review` writes `review/audio/dice/index.html` with every
candidate beside its untrimmed source.

## Music (wiz-war-nzy.3)

- **Generation:** MusicGen (`facebook/musicgen-stereo-medium`, CC-BY-NC 4.0; fine for a game that is never
  monetised) in ComfyUI on the art PC through our node (`tools/comfyui/wizwar_musicgen`, see
  [audio-music-nodes.md](audio-music-nodes.md)). `node tools/audio/music-batch.mjs [id ...]` generates every prompt in
  `TRACKS` with three seeds (101, 202, 303), one job at a time (`tools/music-gen.mjs` waits for an idle queue; a
  pause between jobs), into `audio/raw/music/<id>-<seed>.flac` on the share. Gameplay loops are matching pairs: a
  calm base and a `-tension` layer with the same key and tempo in the prompt, generated with the same seed. No melody
  model is installed, so the pairs rely on the shared prompt (the node takes a `melody` input if one is added).
- **Processing:** `node tools/audio/music-process.mjs [pick|build|review]`. Loops: tempo from the onset envelope
  (nudged to the prompt's bpm), a whole number of bars, the beat-aligned start whose bar best matches the bar one loop
  later, and a one-beat equal-power crossfade of the end into the start; a tension layer is cut to its base's length
  so the two stay in sync. Stingers are trimmed and faded. All are normalised to -18 LUFS with a limiter (true peak
  about -1 dB) and encoded as Opus `.webm` (96 kbps) and AAC `.m4a` (128 kbps) in `assets/audio/music-<id>.*`.
  `pick` writes the default seeds (best seam) to `tools/audio/music-picks.json`; set `"auto": false` to keep a hand
  pick. `build` writes the `music` entries in `data/audio/sounds.json` (licence, source, prompt, seed, bpm, loop
  points; `layer` names a gameplay loop's tension track). `review` writes `review/audio/music/index.html` on the share:
  every candidate with a looping player, a "seam ×2" preview and, for gameplay pairs, base → tension.
- **Playing:** `packages/client/src/music.ts`. The menu theme plays on the lobby list, the Library, the rules and
  replays; the lobby loop in the waiting room; in a match, a gameplay loop fixed by the match id (the tutorial loop
  for scripted games), then the victory or defeat stinger. `musicIntensity` (an enemy wizard within 3 squares, or 6
  for half; life 5 or less, or 8 for half; carrying a treasure) drives `music.intensity(x)`: the engine streams a
  track's tension layer in sync with it (resynced on drift) and crossfades between them over about 3 s, with the
  base dipping only a little (`layerGains`). All of it is on the music bus, so the settings' music volume and mute
  apply; nothing streams before the first gesture. The Library's Music section plays each track, with a tension
  toggle for gameplay loops.

## Ambience beds (wiz-war-nzy.5)

- **Generation:** Stable Audio Open 1.0, prompted as natural field recordings like the natural SFX pass:
  `node tools/audio/stable-audio.mjs --set ambience` generates every bed in `AMB` (`tools/audio/ambience.mjs`) with
  three seeds into `audio/raw/stable-audio/amb-<id>/<seed>.flac` on the share. Beds: `amb-study` (the cosy study's
  room tone), `amb-candle` (the table candle) and four sector beds (`amb-ember`, `amb-arcane`, `amb-tide`,
  `amb-grove`, mapped from the sector colours by `SECTOR_BED`).
- **Processing:** `node tools/audio/ambience.mjs review|build`. Each loop drops the model's first 4 s, keeps a
  steady 20 to 36 s stretch and crossfades (equal power) its last 3 s into its start; a 40 Hz high-pass, a linear
  gain to the bed's loudness and a limiter: the room tone at -32 LUFS, the candle and the four sector beds at -42 LUFS
  (8 dB quieter after review), well under music and SFX. `review` writes
  `review/audio/ambience/index.html` on the share (every candidate, looping); `build` encodes the picks
  (`AMB_PICKS`) as Opus `.webm` (64 kbps) and AAC `.m4a` (96 kbps) in `assets/audio/amb-<id>.*` and writes the
  `ambience` and `sectorBeds` sections of `data/audio/sounds.json`.
- **Playing:** streamed like music (`engine.playBed` / `stopBed`, the `ambience` facade in `audio/index.ts`) on the
  ambience bus, so the ambience volume, mute and voice ducking apply. A positional bed has a `StereoPannerNode` and is
  re-panned and re-levelled with `spatialize` whenever the camera listener moves. `useAmbienceBeds` (`sfx.ts`) plays
  the room tone under a match, the candle at the 3D table's candle (`dressingPlacement`), and the bed of the sector
  colour the player's wizard stands in, crossfading over 3 s as it moves.

## Tutorial voice (wiz-war-nzy.4)

The guide's lines are spoken by Chatterbox (official ResembleAI weights, MIT) through the native ChatterboxTTS node
in ComfyUI, cloning a public-domain LibriVox reference clip (`tools/audio/voice-refs.json`, cut by
`tools/audio/voice-refs.mjs` into the share's `audio/voice-refs/`). `node tools/voice-gen.mjs design` makes the
candidate voices and `review/audio/voice/index.html`; `run` voices every line in `data/locales/en.tutorial.json`,
keyed `<text key>-<text hash>`, and post-processes each (trim, de-ess, -16 LUFS, Opus and AAC) with a lip-sync
JSON of viseme keyframes from the amplitude envelope. Step by step (node pack, models, workflows, settings, approval):
the [voice acting pipeline](audio-voice.md#voice-acting-pipeline); research and the removed `wizwar_tts` node: [audio-voice.md](audio-voice.md). The 26 English lines (voice `yearsley@0.8`) are in
`assets/audio/voice/en/guide/`, looked up per locale by `packages/client/src/audio/voiceLines.ts` (`voiceLine`,
`visemeAt`) and played with `speak(files)` on the `voice` bus, which ducks music and ambience (`engine.speakLine`).

## Visualisers (wiz-war-nzy.9)

`packages/client/src/audio/viz/` (lazy, loaded with the Library or `?ui=gallery`; `SoundPreview-*.js` counts in the
Library bundle budget): `SoundPreview` shows a play button, the clip's waveform and a log-frequency spectrum with peak
hold, in the Library's Sounds, Music and Tutorial voice sections, the effect panels and the gallery's sound rows.

- `clips.ts` decodes clips with an `OfflineAudioContext` (no gesture needed, works muted), slicing sheet sprites by
  their offsets; waveform min/max peaks are cached per clip and width. `dsp.ts` is the pure maths (peaks, sprite
  slices, log bins, an FFT, peak hold, the reduced-motion choice), unit tested in `test/audioViz.test.ts`.
- The engine's `getAnalyser(bus?)` / `releaseAnalyser(bus?)` (facade `index.ts`) create a refcounted `AnalyserNode`
  tap on a bus only while a visualiser animates. When it hears nothing (muted, automation) the spectrum is computed
  from the clip itself at the playhead, so e2e sees it draw.
- Music: the playhead follows the streamed element (`musicTime()`); click or arrow keys on the waveform (a slider)
  play from that point (`seekMusic`). Loops show markers at both ends and the crossfaded seam in gold. One-shots
  replay on click.
- One shared rAF loop (`ticker.ts`) runs only while something plays, is on screen (IntersectionObserver) and the tab
  is visible. Reduced motion: a static spectrum snapshot, no moving playhead, the elapsed time as text.
- Canvases are `aria-hidden`; the text below gives the duration and peak level.
- Voice lines: `voice` (the line's files) loads the line's own file (`loadVoiceClip`), plays it with `speak()` on the
  voice bus (analyser on `voice`), shows Play/Stop and Replay, and takes the playhead from the `speak()` handle's
  `time()` (the wall clock when muted). `onPlayback` reports a playhead getter while playing and null when stopped or
  ended; the Library's Tutorial voice section drives the guide from it (see audio-voice.md).

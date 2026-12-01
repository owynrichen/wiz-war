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

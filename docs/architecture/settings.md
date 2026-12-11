# Player settings

Last reviewed: 2026-12-10

One typed, versioned store for everything a player can change on this device (wiz-war-3e3.14.1,
[specs/007-ui-redesign](../../specs/007-ui-redesign/spec.md)). Code: `packages/client/src/settings.ts`, the menu in
`SettingsMenu.tsx` and `SettingsButton.tsx`. Settings are never sent to the server; the guest profile keeps only the
name, look (wizard parts and treasure chest style) and language (see [auth.md](auth.md)).

```mermaid
flowchart LR
  ls[("localStorage<br/>wizwar.settings = {v, values}")] --> mig["migrate: version up, check each value"]
  legacy[("old keys<br/>wizwar.table, wizwar.cards, wizwar.lang,<br/>wizwar.telemetry ...")] -- "read once, removed" --> mig
  mig --> store["SettingsStore<br/>get, saved, overridden, atLoad, set, reset, subscribe"]
  url["URL ?quality= ?focus= ?table= ?cards= ?lang=<br/>?focusStart= ?focusWidth= ?focusCurve="] -- "this page only, never saved" --> store
  store --> menu["SettingsMenu (lazy), O key"]
  store --> users["useSetting / getSetting:<br/>Board3D quality, effects, shadows, fps cap, FocusLight,<br/>Model3D table wood, CardFace, Camera3D, i18n,<br/>ui/motion, ui/display, Board colorHex"]
  store --> keys["keymap.ts: game, camera, 2D board, O key"]
  store -- setSettingsSource --> audio["audio/audioSettings.ts: bus volumes and mutes"]
  store --> tel["telemetry.ts optedOut, telemetryCore sample ratio"]
```

## The store

- **Definitions**: `SETTINGS` maps each key (`graphics.quality`, `graphics.focus`, `graphics.focusStart|Width|Curve`,
  `graphics.paint`, `graphics.table`, `graphics.cardArt`, `graphics.autoReplay`, `graphics.shadows|effects|particles|tableProps|fpsCap|resolution|board3d`,
  `graphics.cameraView|cameraShake|lookSensitivity|invertLook`, `gameplay.guide`, `audio.<bus>` and `audio.<bus>Muted` for the buses
  master, music, sfx, voice and ambience, `audio.muteHidden|ambienceOn|tutorialVoice|captions`, `gameplay.confirmEnd|confirmCast|showMoves|hints|animSpeed|timerWarnings`,
  `accessibility.reduceMotion|highContrast|textSize|teamColours|teamPatterns|srVerbosity`, `controls.keys|tapTolerance|dragSpeed|leftDrag`, `language.locale`, `privacy.telemetry`, `privacy.analytics`,
  `privacy.telemetrySample`) to its tab, default, a `check` that returns a valid value or `undefined`, and optionally
  the URL parameter that overrides it (`param`, `parse`).
- **Saved form**: `localStorage['wizwar.settings'] = {"v": SETTINGS_VERSION, "values": {...}}`. Unknown keys and
  values that fail their check fall back to the default, so a corrupt or older file never breaks the app. Storage
  that throws (private mode, blocked) leaves settings for this page only.
- **Migrations** (`migrate`): version 0 (no saved settings) reads the old scattered keys listed in `LEGACY`, maps
  them in and removes them, plus the Library's old `wizwar.fxVariant.*` picks. Version 2 (wiz-war-3e3.4.2.9.3) adds
  `gameplay.guide`: settings saved before it keep the Star sage. The migrated form is written back straight away
  (as the current version) so the old keys are read once. Version 3 (wiz-war-gvg) moves ambience and music volumes still at the old default of 1 to the new defaults.
  Future versions add `if (v < n)` steps there, bump `SETTINGS_VERSION` and add a sample from the previous release
  ([change-safety.md](change-safety.md#golden-fixtures), `settingsGolden.test.ts`).
- **URL overrides** (`overridesFrom`): a bad value is ignored. `get` returns the override, `saved` the stored
  value, `overridden(k)` lets the menu say "set by the page address", and `set` drops the override. `atLoad` gives
  the value the page started with, for settings that need a reload (the canvas alpha for the `vignette-layer` focus).
- **React**: `useSetting(k)` and `useSettings()` use `useSyncExternalStore`; non-React code calls `getSetting` or
  `settings().subscribe`.

Not in the store yet: the 2D/3D view (`wizwar.view`, `viewMode.ts`), the camera preset (`Camera3D.tsx`), floating
panel open state (`wizwar.ui.panel.*`, `ui/FloatingPanel.tsx`), and the token and name (`net.ts`).

## The menu

`SettingsButton` (main menu and the game's Menu panel) opens the menu with a click or the O key and lazily loads
`SettingsMenu` on first open (so it costs nothing on the first screen, see [overview.md](overview.md#bundles-and-lazy-chunks)).
The menu's text is `data/locales/en.settings.json`, registered when the chunk loads; only `settings.open`,
`settings.key` and the option names other screens use stay in `en.ui.json`. The Privacy tab also has **Report a
problem** ([problem-reports.md](problem-reports.md)).
The menu is a `ui/Dialog` with `ui/Tabs`, one tab per `SETTINGS_TABS` entry (graphics, audio, gameplay,
accessibility, language, controls, privacy); only settings the game really uses have controls. The Controls tab's
key list captures the next key press (capture phase, so O and Escape don't reach the menu), refuses reserved keys and
flags keys shared by two actions. Gameplay also has the tutorial guide (the Star sage or the Moon aunt). Each tab has
"Reset tab" and there is "Reset all". All labels are `t('settings.*')` keys.

## Consumers

| Setting | Read by |
|---|---|
| `graphics.quality` | `Board3D.tsx` quality tier (with `PerformanceMonitor`; the tier sets the `textureBudget.ts` cap) |
| `graphics.focus*` | `FocusLight.tsx`, `focusShader.ts` (see [rendering-3d.md](rendering-3d.md#focus-and-the-table)) |
| `graphics.paint` | the Look: `Board3D.tsx` and `LibraryPreview3D.tsx` mount `PaintPass.tsx` (Hybrid by default, Off on low quality, `?paint=` overrides; see [rendering-3d.md](rendering-3d.md#painterly-look-wiz-war-8ew48)). Added without a version bump: older saved settings get the default |
| `graphics.table`, `graphics.cardArt` | `Model3D.tsx` `tableWood()`, `CardFace.tsx` drawn or scanned art |
| `graphics.autoReplay` | `Camera3D.tsx` instant replays |
| `graphics.shadows`, `graphics.resolution`, `graphics.fpsCap` | `Board3D.tsx` Canvas: shadow maps (always off on low quality; on high the shadow shaders are always built and the setting only sets the light's `shadow.intensity` and stops `ShadowCache` redrawing the map, so toggling it builds no shaders, wiz-war-ce5), the `dpr` cap (auto: 1 on low, up to 1.5), and the frame-rate cap (30 or 60 runs the Canvas with `frameloop="never"` and `FrameLimiter` calls `advance`; the frame-rate watch that drops to low quality only runs uncapped) |
| `graphics.effects`, `graphics.particles`, `graphics.cameraShake` | `Board3D.tsx` sets `Fx3D.fxQuality` each render: minimal = the low-quality effects, reduced = no painted flipbook sheets (`sheets`), `particles` scales counts (`particles()`, `SpellFx` `count()`, aura emit rates), `shake` gates `shake()` (shakes and impact nudges) |
| `graphics.tableProps` | `TableDressing.tsx` artifact piles: `propsBudget()` in `dressingLayout.ts` (none 0, few 24, normal 90, many 144; `?piles=budget:` wins; low quality still caps at 24) |
| `graphics.board3d` | `viewMode.ts`: off forces the 2D board and disables the 3D toggle (the saved view comes back when turned on) |
| `graphics.cameraView`, `graphics.lookSensitivity`, `graphics.invertLook` | `Camera3D.tsx`: the view a match starts in (`last` = the saved `wizwar.camera`), the first-person drag look speed and vertical invert |
| `audio.<bus>`, `audio.<bus>Muted` | `audio/audioSettings.ts` → `mixer.ts` (wired in `main.tsx` with `setSettingsSource`); each bus row in the menu has a test-sound button (`play` on that bus once `audioReady`) |
| `audio.muteHidden`, `audio.ambienceOn` | `audio/index.ts` via `audioFlag()`: a hidden tab suspends the engine only when on; ambience off never starts (or stops) the beds, on starts the wanted ones again |
| `audio.tutorialVoice`, `audio.captions` | `guideVoice.ts` `useGuideVoice` (the tutorial and the guide picker): off plays no guide line; `unvoiced` hides the bubble's words while a line is actually voiced (the live region still announces it) |
| `gameplay.guide` | `TutorialGame.tsx` (the guide's model and voice set), `GuidePicker.tsx` on the Tutorial sheet (`?guide=` overrides it for the page; see [tutorial.md](tutorial.md#choosing-your-tutor-wiz-war-3e34293)) |
| `accessibility.reduceMotion` | `ui/motion.ts` (with `prefers-reduced-motion`): `--ui-anim-scale` 0, script animations skipped |
| `accessibility.highContrast`, `accessibility.textSize` | `ui/display.ts` sets `<html data-contrast="high">` and `<html data-text-size>`; `ui/tokens.css` swaps the colour tokens and sets the root font size, which scales every rem-based token |
| `accessibility.teamColours` | `Board.tsx` `colorHex()` (Okabe-Ito colours for `colourBlind`): the 2D and 3D pieces, swatches and tints |
| `accessibility.teamPatterns` (`?patterns=`) | `teamPatterns.ts` (off, on, or auto: on with the colour-blind colours, wiz-war-ce5): a pattern per team (stripes, dots, chevrons, checks, crosses) from one 16-unit SVG path tile, drawn as SVG `<pattern>` fills on the 2D board's homes, wizard rings and treasure badges, as a CSS background on swatches and portraits (`PortraitStrip` `pattern`), and as a canvas texture on the 3D floor rings (`TeamRing3D.tsx`, homes, wizards and treasures) |
| `accessibility.srVerbosity` | `Game.tsx` log and `Camera3D.tsx` view announcements: `brief` sets their `aria-live` to off |
| `gameplay.confirmEnd`, `gameplay.confirmCast` | `useGameInteraction.ts` `run()` asks `interaction.ts` `confirmReason()` first (ending Move and Cast with a move, cast, item or use left; any cast) and `Game.tsx` shows the confirm `Dialog` (wiz-war-3e3.2) |
| `gameplay.showMoves`, `gameplay.hints` | `useGameInteraction.ts` `markedSquares` (clicks still move); `Game.tsx` direction and discard hints |
| `gameplay.animSpeed` | `Camera3D.tsx` scene clock (`ANIM_SPEED` × the replay `timeScale`): every 3D clip and effect; `ui/motion.ts` (`html[data-anim-speed]` → `--ui-anim-scale`): every 2D UI animation; `boardMotion.ts`: the 2D board's own CSS animations and transitions (their `playbackRate`, so durations and delays scale by the clock; ambient loops and the self-timed sector turn excepted; jumped to their end under reduced motion), and `Fx2D` timers |
| `gameplay.timerWarnings` | `sfx.ts` `useTimerWarning` |
| `controls.keys` | `keymap.ts` (actions and defaults in `keyNames.ts`): only changed bindings are saved; `keyAction()`/`keyIs()` are read by `useGameInteraction.ts` (moves, cues), `Camera3D.tsx` (rotate, zoom, views, reset, replay, Shift+move pans), `Board2DView.tsx` (zoom, reset, pan) and `SettingsButton.tsx`; tooltips and the camera key line name the bound keys (`keyName()`, `keys.*` strings). Enter, Escape, Tab, Space and 5–9 are reserved |
| `controls.tapTolerance`, `controls.dragSpeed`, `controls.leftDrag` | `pointerGesture.ts` `dragThreshold()` (2D and 3D click-versus-drag, card drags); `Camera3D.tsx` OrbitControls `rotateSpeed`/`panSpeed` and swapped `mouseButtons`/`touches` |
| `language.locale` | `i18n.ts` (also saved to the guest profile with the `lang` message) |
| `privacy.telemetry`, `privacy.telemetrySample` | `telemetry.ts`, `telemetryCore.ts` (see [observability.md](observability.md#opt-out-and-settings)) |
| `privacy.analytics` | `telemetry.ts` `analyticsEnabled()`/`uxEvent()`: pseudonymous UX events (default on; device id `wizwar.analytics.id`, removed by Reset guest and Clear local data, approximate location down to city, device class), read on every event; also off with telemetry off, GPC or DNT (see [observability.md](observability.md#consent)). Added without a version bump. Every settings change is itself reported as a `wizwar.ux.setting` event (key, and the value when it is a flag, number or short word) while analytics is on |

Privacy also has two actions (not settings), each behind an inline confirmation: **reset guest** (`net.ts`
`forgetGuest()` removes `wizwar.token` and `wizwar.name`, then reloads as a new guest) and **clear local data**
(`clearLocalData()` clears this origin's localStorage and sessionStorage, then reloads).

`gameplay.debugBoard` (`?debug`) turns on the developer [board debug overlay](board-debug.md); its Settings row is
listed only while it is on.

Tests: `packages/client/test/settings.test.ts` (defaults, checks, legacy migration, version 1 to 2, URL overrides, reset, blocked storage, the graphics and audio settings), `keymap.test.ts` (bindings, rebinding, conflicts, key names, confirmations, team colours, tap tolerance) and `packages/client/e2e/settings.mjs` (every tab, visible effects, a rebound key in game).

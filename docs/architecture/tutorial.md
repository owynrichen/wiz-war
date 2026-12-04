# Tutorial engine

Last reviewed: 2026-12-04

Guided lessons ([specs/006-rules-reference](../../specs/006-rules-reference/), US3). A tutorial is an ordinary match:
the same engine and rules, started from a fixed scenario, with scripted opponents and a list of steps that watch the
game. It runs entirely in the browser and is never sent to or stored by the server.

| Part | Code |
|---|---|
| Scenario: fixed start on top of a normal setup | `packages/engine/src/scenario.ts` (`applyScenario`, `applyStepSetup`), `Scenario` in `types.ts` |
| Lessons, scripts, checks, the run | `packages/engine/src/tutorial.ts` (`TUTORIALS`, `TutorialRun`, `checkMet`, `nextScriptedAction`) |
| Lesson data | `data/tutorial/basic.json`, `data/tutorial/advanced.json` |
| Lesson text | `data/locales/en.tutorial.json` (step `title`, `say`), Why? links into `en.rules.json` |
| Client | `TutorialGame.tsx` (the run, the guide overlay, highlights, end screen; a lazy chunk with `en.tutorial.json`), `tutorialLayout.ts` (where the guide sits), `tutorial.css`; the main menu's Tutorial sheet (`Lobby.tsx`), routes `/tutorial/basic` and `/tutorial/advanced` (`App.tsx`); `music.ts` plays the tutorial loop |
| Guide wizard | `packages/client/src/GuideWizard.tsx` (canvas for the overlay), `guide.ts` (clips, visemes, step clip mapping), model `assets/models/guide.glb` from `tools/blender/guide.py` |
| Tests | `packages/engine/test/tutorial.test.ts` (both tutorials end to end, restart, setup, scripts, paced runs), `packages/client/test/tutorial.test.ts` (text namespace, card names, voice per locale, placement), `packages/client/e2e/tutorial.mjs` (both tutorials through the UI, the fall, timing; with `LANG_TAG` the pseudo soak), the tutorial journeys in `e2e/a11y.mjs` |

## Where it runs: the client (wiz-war-3e3.4.2.3)

The tutorials run entirely in the browser: `TutorialGame.tsx` holds a `TutorialRun` from the shared engine and shows
it through the normal `Game` screen with a local `St`/`Api` (`viewFor` and `listActions` for the human; `act` calls
`run.act`). Nothing is sent to the server, so a tutorial needs no match, seat, timer or persistence, works while
reconnecting, and can't be abused to create server load. Leaving or reloading starts the tutorial again (no resume).
A server-side match would have needed a special match kind, scripted seats and restart support in `MatchManager`
for no gain: the lessons are single-player and the engine is the same on both sides.

- **Pacing**: the client's run is `paced` (`new TutorialRun(t, names, look, { paced: true })`): `act`, `next` and
  `restart` only check the steps, and the UI calls `tick()` for each scripted action after a natural delay (700 ms,
  `?pace=<ms>` overrides it). `scriptedTurn` says whether one is due. Unpaced runs (tests, tools) settle at once.
- **No step waits forever**: a scripted action that throws is retried, and after three failures the step is skipped
  (logged as `wizwar.client.tutorial.script`); Skip is always there. The e2e gives each step a deadline and the basic
  tutorial 10 minutes (SC-004; about 30 s when driven by the test).
- **Advanced is always available** in the menu; it suggests the basic tutorial first until that's finished on this
  device (`localStorage` `wizwar.tutorial.done`, the only thing remembered).
- **Text** comes with the chunk: `TutorialGame.tsx` calls `registerMessages(en.tutorial.json)` (`i18n.ts`), so the first
  screen doesn't carry it. Step `params` naming a player become names; naming a card id they become the card's name
  in the reader's language (`stepParams`), shown in bold. The lobby's own tutorial strings are in `en.ui.json`.

## The guide overlay (wiz-war-3e3.4.2.4)

- The guide (`GuideWizard`, the step's `guideClip` while talking, `pointClip` towards the first highlight after,
  `surprised` on a fall, `cheer` at the end) and its speech bubble (lesson n of total, title, the line; Next for
  read-only, missed and fallen steps, Why? into the rules (they open over the tutorial, which keeps running), Skip,
  Leave with a confirmation `Dialog`) sit at the game stage's `.tutorial-slot`, measured, but drawn outside the
  game's layers (`position: fixed`, z 45) so they stay above its prompts.
- **Placement** (`guidePlacement`): the slot's corner, else the other bottom corner, else the top under the turn
  panel (start, then end), whichever covers no highlight and none of the game's pop-ups (respond prompt, a card's
  actions, board choices); if every place covers something, the least. While you aim a card and nowhere is clear the
  bubble folds to its title and buttons (the line stays in the live region). With a respond prompt up the guide goes
  to the top and the prompt moves down below it. Never over the hand.
- **Highlights**: each step's `highlight` is found on screen (2D board squares `data-sq`, wizards `data-player`,
  treasures `data-treasure`, edges between two squares; hand and prompt cards `data-def`; controls `data-tutorial`:
  `endMoveCast`, `draw`, `pickUp`, `drop`, `respond`, and `energy` for the energy cards in hand) and followed as the
  board moves. A painted gold glow ring goes round each over a dimmed backdrop with holes; the layer is
  `pointer-events: none`, so nothing under it is blocked. The 3D board shows no rings (the bubble still says what
  to do).
- **Accessibility**: the guide is `aria-hidden`; each step (and a fall) is announced in a polite live region; Next
  (or Try again) takes focus on steps that wait for it, otherwise focus stays in the game; the end screen focuses
  its first choice. Reduced motion: still guide, no pulsing rings.
- **Phone** (≤ 600 px): a small portrait with the bubble across the width above the hand.
- **The fall** (advanced lesson 8): "You've fallen" with the restart line and Try again (`run.next()` restores the
  snapshot).
- **The end**: the game's own end screen is hidden (`Game tutorial`); the last step shows the guide cheering and its
  choices (Advanced tutorial, Play a match, Read the rules) and Back to the menu.
- **Voice**: `voiceLine(lang(), sayKey, caption)`: a voiced line only when the current locale has one whose caption
  hash matches the bubble's text; then `speak(files)` on the voice bus (music ducks) and `visemeAt` drives the mouth.
  Otherwise no audio (never another language's), the caption and the talk clip for about reading time.

## Scenario

`newGameFromConfig(config)` deals a normal game, then `applyScenario` (when `config.scenario` is set) places
wizards and treasures, deals chosen hands and items (taking the cards from the deck, or making them), stacks
`deckTop` in draw order, fixes the first `dice` results and the first player, and sets `minLife` floors. Everything
else (shuffle, RNG) stays seeded, so a tutorial is as deterministic as any match.

The same mechanism serves the e2e servers: `E2E_SCENARIO` (JSON with `seed`, `scenario`, `victoryPoints`) makes
`MatchManager.start` use it for every match. It is for tests only and is never set in production (see
[ci.md](ci.md#no-win-servers-and-e2e_scenario) and [threat-model.md](threat-model.md)).

## Lessons

A `Tutorial` names its players (one human, the rest `scripted`), the match (seed, board side, schools, victory
points), the scenario, each scripted wizard's `WizardScript` and the `steps`. A `TutorialStep` has:

- `title`, `say` (locale keys) and `params`; `highlight` (wizard, home, treasure, square, path, edge, card or a UI
  control); `rules` (Why? sections); the guide's animation `clip`;
- `complete`: a `TutorialCheck` (`next`, `event`, `carrying`, `hasItem`, `speed`, `life`, `at`, `hidden`, `effect`,
  `turn`, `settled`, `winner`, `dead`, `all`, `any`), evaluated by `checkMet` against log events since the step began;
- optional `missed` (the step can no longer be done: say so and move on), `mortal` (lift these wizards' `minLife`
  floor), `restart` (a condition such as the human dying that puts the step back), `setup` (cards that must be in
  hand and life, applied as the step begins) and `end` (the choices offered at the end).

## Scripted opponents

A `WizardScript` lists turns of `ScriptAction`s that name cards by definition id; `resolveScriptAction` finds the
card in hand (and energy cards) and builds the engine `Action`, or skips the action when it is no longer possible.
`respond` lists counters to play, in order, whenever the wizard is asked to respond. `nextScriptedAction` walks the
`ScriptCursors` and falls back to `endMoveCast`, passing, or drawing `draw` cards when a turn's script runs out.

## The run

```mermaid
sequenceDiagram
  participant UI as Client (guide overlay)
  participant R as TutorialRun
  participant E as Engine
  UI->>R: new TutorialRun(tutorial, names, look)
  R->>E: newGameFromConfig(tutorialConfig) + applyScenario
  R->>R: beginStep: minLife floors, step setup, snapshot if restart
  R->>R: settle
  UI->>R: act(action)
  R->>E: applyActionMut, actions.push
  loop settle until the human is needed (max 500)
    R->>R: evaluate: restart.when → fallen, complete → advanceStep, missed.when → missed
    R->>E: nextScriptedAction → applyActionMut (illegal scripted moves skipped)
  end
  alt fallen
    UI->>R: next() → restart(): snapshot state, cursors and actions restored
  else read-only step
    UI->>R: next() → advanceStep
  end
```

- Scripts wait while the guide is talking (a `next` step, a missed or fallen step).
- **Snapshots and restart**: a step with `restart` takes a snapshot (state, script cursors, action count, step
  sequence) as it begins, after its `setup`. `restart()` restores it and truncates `actions`, so the log still
  replays. `skip()` moves on whatever the check.
- **Replays**: `actions` keeps every applied `{playerId, action}`; with `tutorialConfig` it replays the run, unless
  a step `setup` changed the state (see [replay-persistence.md](replay-persistence.md#tutorials)).

## The guide wizard

The guide is its own model (`guide.glb`, built by `tools/blender/guide.py` from the wizard kit's parts): an old
wizard with big spectacles, a star-patterned robe, a staff and an owl familiar. It isn't a player wizard: no `team`
material, no kit swapping. `data/art/clips.json` (`guide`) lists its clips and mouth shapes, and
`tools/check-models.mjs` checks the model carries them.

| Clip | Use | Kind |
|---|---|---|
| `idle` | breathing, the owl looking round | loop |
| `talk` | gesturing while a bubble is new | loop |
| `point-left`, `point-right` | at a highlight, on the viewer's left or right of the guide (`pointClip`) | loop |
| `think` | pondering (hand on the beard) | loop |
| `cheer` | lesson complete | one-shot |
| `wave` | hello and goodbye | one-shot |
| `surprised` | "You've fallen" | one-shot |

Mouth shapes for lip sync are morph targets `viseme-A`, `viseme-E`, `viseme-O` and `viseme-MBP` on the `mouth` mesh
(the basis is `rest`). `<GuideWizard clip viseme cue />` fills its container with a small canvas, plays the clip
(one-shots settle back into `idle`; `cue` replays), eases the mouth to the viseme, holds a still pose under reduced
motion, and is `aria-hidden` (the speech bubble carries the words). Steps name player-wizard clips (`clip` in the
lesson data); `guideClip` maps them to the nearest guide clip (`victory` → `cheer`, `death` → `surprised`, others →
`talk`). The Library shows it under Wizards & forms › Tutorial (`/library/wizards/guide`), and speaking each voiced line under Tutorial voice (`/library/voice/<key>`, see audio-voice.md). It isn't preloaded with
the board models.

Voiced lines (wiz-war-nzy.4, [audio-voice.md](audio-voice.md)): each spoken line has a `<key>-<hash>.lipsync.json`
beside its audio with `duration` and `visemes: [{t, v}]` keyframes (`v` one of `VISEMES`, times in seconds from the
start of the trimmed audio), from Whisper word timings mapped to mouth shapes, or from the amplitude envelope. The
player holds each viseme until the next keyframe and passes it as `viseme`; captions stay in the speech bubble.
The lookup for the UI is `packages/client/src/audio/voiceLines.ts`: `voiceLine(locale, textKey, caption)` → the
line or null (captions only: no voice for that locale, or a stale caption; never English audio for another
locale), `speak(line.files)` from `audio/index.ts` → a handle with `time()`, `stop()` and `done`, `loadVisemes(line)`
and `visemeAt(keys, handle.time())` → the `viseme` prop. Details: [audio-voice.md](audio-voice.md#locales).

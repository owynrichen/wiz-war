# Tutorial engine

Last reviewed: 2026-12-03

Guided lessons ([specs/006-rules-reference](../../specs/006-rules-reference/), US3). A tutorial is an ordinary match:
the same engine and rules, started from a fixed scenario, with scripted opponents and a list of steps that watch the
game. It runs entirely in the browser and is never sent to or stored by the server.

| Part | Code |
|---|---|
| Scenario: fixed start on top of a normal setup | `packages/engine/src/scenario.ts` (`applyScenario`, `applyStepSetup`), `Scenario` in `types.ts` |
| Lessons, scripts, checks, the run | `packages/engine/src/tutorial.ts` (`TUTORIALS`, `TutorialRun`, `checkMet`, `nextScriptedAction`) |
| Lesson data | `data/tutorial/basic.json`, `data/tutorial/advanced.json` |
| Lesson text | `data/locales/en.tutorial.json` (step `title`, `say`), Why? links into `en.rules.json` |
| Client | `Game.tsx` reserves a `.tutorial-slot` for the guide's overlay; `music.ts` plays the tutorial loop for scripted games. The overlay UI is still to come |
| Guide wizard | `packages/client/src/GuideWizard.tsx` (canvas for the overlay), `guide.ts` (clips, visemes, step clip mapping), model `assets/models/guide.glb` from `tools/blender/guide.py` |
| Tests | `packages/engine/test/tutorial.test.ts` (both lessons played end to end, restart, setup, scripts) |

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

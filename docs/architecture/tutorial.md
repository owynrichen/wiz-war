# Tutorial engine

Last reviewed: 2026-12-02

Guided lessons ([specs/006-rules-reference](../../specs/006-rules-reference/), US3). A tutorial is an ordinary match:
the same engine and rules, started from a fixed scenario, with scripted opponents and a list of steps that watch the
game. It runs entirely in the browser and is never sent to or stored by the server.

| Part | Code |
|---|---|
| Scenario: fixed start on top of a normal setup | `packages/engine/src/scenario.ts` (`applyScenario`, `applyStepSetup`), `Scenario` in `types.ts` |
| Lessons, scripts, checks, the run | `packages/engine/src/tutorial.ts` (`TUTORIALS`, `TutorialRun`, `checkMet`, `nextScriptedAction`) |
| Lesson data | `data/tutorial/basic.json`, `data/tutorial/advanced.json` |
| Lesson text | `data/locales/en.tutorial.json` (step `title`, `say`), Why? links into `en.rules.json` |
| Client | `Game.tsx` reserves a `.tutorial-slot` for the guide's overlay; `music.ts` plays the tutorial loop for scripted games. The guide UI is still to come |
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

# Tutorial engine

Last reviewed: 2026-12-12

Guided lessons ([specs/006-rules-reference](../../specs/006-rules-reference/), US3). A tutorial is an ordinary match:
the same engine and rules, started from a fixed scenario, with scripted opponents and a list of steps that watch the
game. It runs entirely in the browser and is never sent to or stored by the server.

| Part | Code |
|---|---|
| Scenario: fixed start on top of a normal setup | `packages/engine/src/scenario.ts` (`applyScenario`, `applyStepSetup`), `Scenario` in `types.ts` |
| Lessons, scripts, checks, the run | `packages/engine/src/tutorial.ts` (`TUTORIALS`, `TutorialRun`, `checkMet`, `nextScriptedAction`) |
| Lesson data | `data/tutorial/basic.json`, `data/tutorial/advanced.json`, `data/tutorial/malefic-curses.json` |
| Lesson text | `data/locales/en.tutorial.json` (step `title`, `say`), Why? links into `en.rules.json` |
| Client | `TutorialGame.tsx` (the run, the guide overlay, highlights, end screen; a lazy chunk with `en.tutorial.json`), `tutorialLayout.ts` (where the guide sits), `tutorial.css`; the main menu's Tutorial sheet (`Lobby.tsx`), routes `/tutorial/basic` and `/tutorial/advanced` (`App.tsx`); `music.ts` plays the tutorial loop |
| Guide wizard | `packages/client/src/GuideWizard.tsx` (canvas for the overlay), `guide.ts` (clips, visemes, step clip mapping), `guideVoice.ts` (the voice hook), `GuidePicker.tsx` (choosing your tutor); models `assets/models/guide.glb` (the Star sage, `tools/blender/guide.py`) and `guide-moon.glb` (the Moon aunt) |
| Tests | `packages/engine/test/tutorial.test.ts` (both tutorials end to end, restart, setup, scripts, paced runs), `packages/engine/test/tutorialOffScript.test.ts` (off-script play and a seeded fuzz, see [Staying in step](#staying-in-step-with-the-player-wiz-war-3e34210)), `packages/client/test/tutorial.test.ts` (text namespace, card names, voice per locale, placement), `packages/client/e2e/tutorial.mjs` (both tutorials through the UI, the fall, timing; with `LANG_TAG` the pseudo soak), `packages/client/e2e/tutorialOffScript.mjs` (every lesson off script, with `?tutorialDebug`), `packages/client/test/tutorialFocus.test.ts` and `packages/client/e2e/tutorialFocus.mjs` (focus and click-by-click guidance), the tutorial journeys in `e2e/a11y.mjs` |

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
  to the top and the prompt moves down below it. Never over the hand. With the game's top bar (wiz-war-n7h) the top
  is under the turn line, and on phones over the bar; a phone guide that would sit over a lit click above the
  peeking hand goes up there too (while no card's actions are open).
- **Highlights**: each step's `highlight` is found on screen (2D board squares `data-sq`, wizards `data-player`,
  treasures `data-treasure`, edges between two squares; hand and prompt cards `data-def`; controls `data-tutorial`:
  `endMoveCast`, `draw`, `pickUp`, `drop`, `respond`, and `energy` for the energy cards in hand) and followed as the
  board moves. A painted gold glow ring goes round each over a dimmed backdrop with holes; the layer is
  `pointer-events: none`, so nothing under it is blocked. On the 3D board the same things are projected through
  the camera (see [Focus](#focus-what-the-guide-talks-about-wiz-war-y5k)).
- **Accessibility**: the guide is `aria-hidden`; each step (and a fall) is announced in a polite live region; Next
  (or Try again) takes focus on steps that wait for it, otherwise focus stays in the game; the end screen focuses
  its first choice. Reduced motion: still guide, no pulsing rings.
- **Phone** (≤ 600 px): a small portrait with the bubble across the width above the hand.
- **Folding once said** (wiz-war-49z, `bubbleCollapse.tsx`, also in the menu tour): when the voice ends (+1.2 s),
  or after a reading-time estimate (`readingMs`, ~3 words/s, 4-20 s) when the line isn't heard (muted, captions
  only, no recording), the whole dialog hides (wiz-war-7et: progress, title, words, hint and the Next, Back, Why?, Skip and Leave
  buttons); only the speech button on the tutor's portrait stays, and the highlights and doing-the-action still
  advance the step. The button (`aria-expanded`, `aria-controls` the dialog, `aria-keyshortcuts="T"`; the T key
  toggles it outside text fields) opens it again; a gold dot (`data-fresh`) marks a line not yet reopened. Each new
  line opens the dialog, then folds again once said. The live region sits outside the dialog and keeps the words. Accessibility setting `accessibility.keepBubble` ("Keep the tutor's words open") turns folding off.
- **The fall** (advanced lesson 8): "You've fallen" with the restart line and Try again (`run.next()` restores the
  snapshot).
- **The end**: the game's own end screen is hidden (`Game tutorial`); the last step shows the guide cheering and its
  choices (Advanced tutorial, Play a match, Read the rules) and Back to the menu.
- **Voice**: `useGuideVoice` (`guideVoice.ts`) → `voiceLine(lang(), sayKey, caption, guide)`: a voiced line only when the
  current locale has one for the chosen guide whose caption hash matches the bubble's text; then `speak(files)` on the voice bus (music ducks) and `visemeAt` drives the mouth.
  Otherwise no audio (never another language's), the caption and the talk clip for about reading time.

## Focus: what the guide talks about (wiz-war-y5k)

A step's `focus` (data/tutorial/*.json, `TutorialFocus` in `tutorial.ts`) lists what its line talks about: `wizard`,
`home`, `treasure`, `square`, `door` and `wall` (edge keys), `portal` (a marker's square), `los` (the squares between
two wizards), `hand`, `pile` (`deck`/`discard`), `playArea` and `lifeDial`. Helpers: `packages/client/src/tutorialFocus.ts`.

- **Rings**: each focus gets a ring (`data-kind="focus:<kind>"`) as well as the step's `highlight`, over the same
  dimmed backdrop, plus a dashed **pointer** from the guide's portrait to the first ring (it marches; still under
  reduced motion). In 2D rings come from the board's DOM; in 3D from `cameraBus.projectPoints` (the camera rig
  registers a projector) round each square's corners (and a wizard's height), and from `tablePointsOf` for piles,
  play areas and life dials. High contrast (`html[data-contrast='high']`) and forced colours draw them solid with no
  glow. The guide's `point-left`/`point-right` follows the first ring's on-screen position in both views.
- **Camera**: `cameraBus.setTutorialFocus({ key, squares, table, player })` per step (`clearTutorialFocus(key)` when
  it ends, deferred a tick so the next step's focus replaces it without a bounce). The 3D rig (`Camera3D.tsx`)
  glides to a `fitPose` of the points plus the human's wizard, keeping the current angle and never closer than 9
  units, and back to the view it left when cleared; it skips Follow and First person and replays, pauses its own
  re-framing while focused, and lets go for good when the player drags, pans, zooms or picks a view (no return).
  Reduced motion cuts. The 2D board (`Board2DView.tsx`) zooms in to frame the squares and the wizard, includes them
  in its on-your-turn follow, and goes back to the saved view when cleared unless the player moved it. While you
  aim the lesson's card, the focus is its target instead (it may be under the hand).
- **Announcement**: the live region adds "Look: <things>" (`tutorial.focus.*` labels).
- **Placement**: the guide avoids the rings you must click three times as hard as the focus rings; when nowhere is
  clear of them on a step that waits for you, the bubble folds to its title, the click line and buttons until the
  click or the step changes. Steps you read (Next) never fold.

## Leading every click (wiz-war-3e3.4.2.11)

A step's `play` (`{ card, target?, counter?, boost?, energy? }`) names the card a lesson plays. The overlay reads the
game screen's interaction state from its DOM (`readUi`: the selected hand card, its inspect panel, an energy option,
aiming, a confirm dialog, the respond prompt, what it offers and the chosen counter) a few times a second, and
`subStep(step, ui)` gives the next click with its own highlight and line (`tutorial.sub.*`, shown under the line as
`.guide-substep`, `data-sub` on the rings layer, announced politely):

| Under way | Lit | Line |
|---|---|---|
| nothing | the step's own highlights (the card in the hand) | the step's |
| the card's panel open | Aim (`.card-target`), or its action / boost (`.card-action`), after an energy option if `energy` | `aim`, `action`, `boost`, `energy` |
| aiming | the `target` on the board (and the camera frames it) | `target` |
| a confirm dialog (Gameplay setting) | its confirm | `confirm` |
| another card picked up | its Cancel | `putBack` |
| a respond prompt offering the card (`counter`) | the card, then its target choice, then Confirm | `counter`, `counterTarget`, `counterConfirm` |
| another counter chosen | Back | `counterBack` |

Cancelling or backing out returns to "nothing", so the card's ring comes back. The audit (unit test) requires `play`
on every lesson whose goal is a cast, counter, boost, roll or item: basic counter, attack, energy, items; advanced
boost, durations, evade, ambush, win. The sub-step lines are captions only (not voiced); the voiced step lines are
unchanged.

- **Tests**: `packages/client/test/tutorialFocus.test.ts` (every focus valid on its step's board, lines that name a
  door, portal, treasure, home base, wall or sight have a focus for it, labels, sub-step sequences with cancel and
  put back, the audit); `e2e/tutorialFocus.mjs` (`VIEW=2d|3d`, suites `tutorialFocus` and `tutorialFocus3d`): every
  focused lesson lights its things inside the board view with "Look:" announced (3D: the camera holds the focus),
  every card lesson is done by clicking only the lit rings, a cancel and a wrong card are recovered by the rings, and
  in 3D a drag lets go of the focus and reduced motion cuts (CI's software GL runs the basic tutorial in 3D; `TUTORIAL=both` with a GPU runs both). Screenshots: `review/tutorial/focus/` on the share.

## Choosing your tutor (wiz-war-3e3.4.2.9.3)

Two guides teach the tutorials: the **Star sage** (`guide`, the default) and the **Moon aunt** (`guide-moon`), each a
model (`guide.glb`, `guide-moon.glb`) and a voice set (`voice-lines.json` `lines.<locale>.guide` and
`.guide-moon`, the same text keys).

- **The choice** is the setting `gameplay.guide` ([settings.md](settings.md)): saved on this device, in Settings ›
  Gameplay, and `?guide=guide-moon` for one page.
- **The picker** (`GuidePicker.tsx`, lazy, on the main menu's Tutorial sheet above the two tutorials): a radio group
  (`fieldset` with the legend "Your guide") of the two portraits (`GuideWizard model=…`), each with a short
  description and **Hear hello**, which plays the basic welcome line in that guide's voice with lip sync (Stop
  stops it; the caption shows under the portrait, with "captions only" where the language isn't voiced).
- **The run**: `GuideOverlay` passes the chosen id to `GuideWizard model` and to `useGuideVoice`, so the model and
  the lines are that guide's. A line missing for that guide (or language, or with a stale caption) shows as captions
  only. `.guide` carries `data-guide` (and `data-voiced`), `.guide-wizard` `data-model`.
- **Muted sound** (automation, the voice bus off) or a voice clock that doesn't start (a suspended audio context):
  the mouth still moves to a voiced line's lip sync on the wall clock, for both guides. The picker's portrait carries
  `data-line="playing"` once the line's mouth clock runs; the e2e records the portrait's mouth shapes from before
  the click rather than sampling.
- **Tests**: `settings.test.ts` (default, migration, saved, `?guide=`); `e2e/tutorial.mjs` `guides()`: the picker
  shows both, the Moon aunt's hello moves her mouth through her lip sync, the basic tutorial's first lessons with her
  (her model and lines), then the Star sage chosen in Settings › Gameplay (his model and lines, none of hers).
  Screenshots: `review/tutorial/guide-choice/` on the share.

## The main menu tour (wiz-war-hmf)

[specs/011-menu-tour](../../specs/011-menu-tour/spec.md). On a first visit the chosen tutor shows the player round the
main menu, one button at a time (`data/tutorial/menu-tour.json`: `target` is a menu button's `data-tour` name).
`menuTourState.ts` (first screen) decides: once per device (`wizwar.menuTour`), not over `?join`/`?replay`, and not
for browser automation unless the URL has `?menuTour`; Settings > Gameplay "Replay menu tour" clears it and fires
`wizwar-menu-tour`. The Lobby waits until nothing is loading or open, then lazy-loads `MenuTour.tsx`, which reuses the
`.guide` bubble, `Highlights` (`GuideHighlights.tsx`), `GuideWizard` and `useGuideVoice`; low-tier devices
(`viewHint.ts`) get the still `assets/ui/tutor-<guide>.webp` instead. It lives on the menu only, so it never meets the
"Try the 2D board?" dialog, which opens on entering play.

```mermaid
flowchart LR
  L[Lobby mounts] --> Q{shouldShowTour}
  Q -- no --> X[nothing loaded]
  Q -- yes --> W[wait: connected, loaded, fonts, no dialog]
  W --> M[lazy MenuTour]
  M --> S[mark seen]
  S --> N[steps: ring, bubble, voice or captions]
  N --> E[Skip / Esc / Done]
  R[Settings: Replay menu tour] --> W
```

## Expansion lessons (wiz-war-pjh.3)

**Expansions: Malefic Curses** (`data/tutorial/malefic-curses.json`, route `/tutorial/malefic-curses`, the third
entry on the Tutorial sheet) is a match with `match.expansions: ['malefic-curses']` (passed on by `tutorialConfig`)
against a quiet Grimbald whose script is empty. Seven lessons in one turn: welcome, random energy (boost speed; the
fixed die rolls 3), flash energy (Fireball with Flash Energy 6, which never offers a boost), placing Hex of
Teleportation on (3,2), stepping on it (the fixed die 4 throws you west over a wall to (0,2)), the teleport rule (and
the base Teleport match option), and an end with "if one target cancels, nobody is hit". Random energy goes first
so the Fireball can only take the flash card. The lesson waits for the expansion code (`ensureExpansions`, wiz-war-pjh.5)
before it starts (`App.tsx`), as the rules reference does for its figures. Text `tutorial.mc.*`; voice set `tutorial-expansions`
([audio-voice.md](audio-voice.md#line-sets-and-approval-wiz-war-hmf)), captions only until approved. Tests:
`packages/engine/test/tutorialMaleficCurses.test.ts` (playthrough, replay, ending the turn early, a seeded fuzz),
`e2e/tutorial.mjs` with `TUTORIAL=expansions` (suites `tutorialExpansions`, `tutorialExpansionsPhone`, also in the
WebKit phone shard; part of `TUTORIAL=both` and the pseudo soak).

**Expansions: Bestial Forces** (`data/tutorial/bestial-forces.json`, route `/tutorial/bestial-forces`, the fourth entry
on the Tutorial sheet; wiz-war-pjh.1.12) is a match with `match.expansions: ['bestial-forces']` against the same quiet
Grimbald (at 3,0), both on their second turn so creatures may attack. Nine lessons: welcome, summoning Grendel on
(2,1) (the fixed die 2 costs 1 life, Grendel has 8), activating him (a tap on his square), walking him east to (3,1),
his claw at Grimbald (die 3: 4 damage), ending the activation (the `endActivation` button), readying the Eye of
Horus (one relic or one treasure), calling up a Spirit of the Bear on (3,2), and the end. It waits for the Bestial
Forces code like the Malefic Curses lesson. Text `tutorial.bf.*`; voice set `tutorial-bestial` (review copies in
`review/audio/tutorial-bestial/<guide>/`, captions only until approved). Tests:
`packages/engine/test/tutorialBestialForces.test.ts`, `e2e/tutorial.mjs` (`TUTORIAL=expansions` or `bestial`, 2D;
the 3D run is wiz-war-pjh.1.25).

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
- `complete`: a `TutorialCheck` (`next`, `event`, `carrying`, `hasItem`, `holds`, `speed`, `life`, `at`, `hidden`,
  `effect`, `turn`, `settled`, `winner`, `dead`, `not`, `all`, `any`), evaluated by `checkMet` against log events
  since the **tutorial** began (a goal reached early still counts);
- optional `missed` (one or a list of `{when, say}`, event checks since the step began: the step can no longer be
  done as asked, say why and move on), `guard` (actions held once with a "not yet" hint), `mortal` (lift these wizards' `minLife`
  floor), `restart` (a condition such as the human dying that puts the step back), `setup` (cards that must be in
  hand and life, applied as the step begins) and `end` (the choices offered at the end).

## Staying in step with the player (wiz-war-3e3.4.2.10)

Players don't follow the script: they walk before reading, end the turn early, pass, play other cards first,
double-click. The guide and the board must never disagree (the guide asking for something already done, or waiting
for something that can no longer happen, or an opponent acting while the guide talks about something else).

| Divergence (found by the off-script tests) | Fix |
|---|---|
| Walking through the door (or boosting through the portal) while the welcome is still up: the next lesson waited for an event that had already happened | **Tolerant goals**: `complete` event checks look back to the start of the tutorial (`run.lessonSeq`); `missed` and `restart` still look from the step's start. The boost lesson's goal also accepts being already through the portal |
| Ending the turn before a lesson's goal: Grimbald (or both rivals) played their scripted turn under the wrong lesson, and the counter lesson then waited for a Zot! already cast | **Missed, then re-sync**: own-turn lessons (`move`, `boost`, `portal`) are missed when the turn passes; the guide says so and the scripted wizards wait until Next |
| A scripted attack that never comes (the wizard can't see you: no Zot!, no Fireball) | `missed` when your next turn begins with nothing cast (`counter`, `evade`), with its own line |
| The lesson's card gone (discarded or used elsewhere) | `missed` with `holds`/`not` checks (`attack`, `energy`, `items`, `durations` after a round without Invisible) |
| A goal that also ends the phase: picking up Grimbald's treasure ends your move, and the energy lesson (which starts on your next turn) came straight after, so nobody said to end the turn (wiz-war-n8h) | **A turn-end lesson**: basic `endTurn` follows `treasure`, lights Draw, and completes only on a turn check (Grimbald's turn, or your next Move & Cast), never on an event, which would look back to the lesson's start. Audit: the other lessons that end a turn either are this kind of step (`endPhase`) or name the turn end in their own goal (`durations`: the effect gone; `opponents`: your Discard & Draw) |
| Winning before the last lessons | the run jumps to the end when the game has a winner |
| Ending the turn or passing too soon | **Guard rails** (`guard`): `run.hint(action)` returns `tutorial.guard.endTurn` / `tutorial.guard.pass` the first time in a step while the goal isn't met (and its `when` holds, e.g. you still hold Shield); the client shows it in the bubble and doesn't act. Pressing again goes ahead, so the legal game is never blocked. Passing on your own spell is never held |
| Double clicks: Next then Why? sliding under the pointer; Try again restarting twice; a guarded action pressed twice | a guide button pressed within 350 ms of a press on the previous step is ignored; a held action pressed again within 600 ms of its hint is ignored (Skip is not debounced: each press counts) |

- **Scripted wizards never act while the guide talks** (a read-only, missed or fallen step): `tick()` and
  `scriptedTurn` stop there, in paced and unpaced runs.
- **Restart snapshots** restore the state, script cursors, the action count and the step's start; the guard hints
  reset, so the restarted step behaves as the first time (tested falling twice).
- **Trace**: `run.trace` keeps the last 300 entries `{seq, step, who, scripted, what}`: every action (human and
  scripted, including skipped scripted moves) and every guide event (step, missed with its line, fallen, restart,
  skip, hint, re-sync).
- **`?tutorialDebug`**: an overlay (top end, `pointer-events: none`) with the step, the turn, its goal and missed
  checks (met or not) and the latest trace; `window.__tutorialDebug` has the same for tests. Screenshots:
  `review/tutorial/sync/` on the share.
- **Tests**: `tutorialOffScript.test.ts` plays named off-script cases for every lesson, then a seeded fuzz (random
  legal actions at random points, then following the guide, the AI standing in where the lesson needs a player's
  own judgement) asserting after every action that the guide's goal isn't already met, its text exists, a won game
  is at the end, no scripted action happened during a read-only step, and the tutorial reaches the end (12 seeds per
  tutorial in CI; `TUTORIAL_FUZZ=<n>` for more: 150 seeds each pass except 2 advanced seeds where the stand-in AI
  dithers on the last lesson, picking a treasure up and dropping it, not a tutorial fault).
  `e2e/tutorialOffScript.mjs` (suite `tutorialOffScript`, CI shard `2d-tutorial-sync`, main lane, about a minute)
  does the same through the UI for every lesson of both tutorials.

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

- Scripts wait while the guide is talking (a `next` step, a missed or fallen step), so they never run ahead of the
  guide.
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

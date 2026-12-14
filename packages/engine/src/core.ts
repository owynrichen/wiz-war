// The engine without the expansion schools' code (wiz-war-pjh.5): the client bundles this (vite alias) and loads
// expansions/index.ts on demand (packages/client/src/expansions.ts). Node (server, AI, tools, tests) uses index.ts.
import './cards/attacks.js';
import './cards/counters.js';
import './cards/neutral.js';
import './cards/items.js';
import './cards/movement.js';
import './custom/interpret.js';
import './moves.js';
import { newGameFromConfig } from './setup.js';
import type { MatchConfig, GameState } from './types.js';

export * from './types.js';
export { RULES_VERSION } from './version.js';
export { both, card, english, ENGINE_MESSAGES, formatMessage, isMsg, list, m, objectMsg, type Msg, type MsgArg, type Text } from './msg.js';
export * from './board.js';
export {
  ALL_CARDS,
  CARD_DEFS,
  BASE_SCHOOLS,
  SELECTABLE_SCHOOLS,
  SECTORS,
  EXPANSIONS,
  EXPANSION_IDS,
  EXPANSION_CARDS,
  READY_EXPANSION_SCHOOLS,
  PLAYABLE_EXPANSION_SCHOOLS,
  readyExpansionSchool,
  selectableSchools,
  expansionOf,
  playableCards,
} from './data.js';
export { applyAction, applyActionMut, RuleError, castVariants, itemUseVariants, counterOptions, energyValueOf, maxDraw } from './engine.js';
export { listActions, type LegalAction } from './legal.js';
export { copyState, viewFor, type GameView, type PlayerView } from './view.js';
export { applyViewPatch, diffView, type PatchOp, type ViewPatch } from './viewPatch.js';
export { victoryPoints, handCount, handLimit, baseSpeed, form, canSee } from './rules.js';
export { IMPLS, implKey, slug } from './registry.js';
export { CREATURE_RULES } from './hooks.js';
export { matchSchools } from './state.js';
export { hashSeed, rollDie, ROLL_LISTENERS, rulesSeq, withoutDieEvents, type RollInfo } from './rng.js';
export { defaultChest, defaultLook, isValidLook, TREASURE_STYLES, LOOK_OPTIONS, LOOK_SLOTS, randomLook, sanitizeLook, type LookSlot, type WizardLook } from './look.js';
export {
  BUILTIN_PARAMS,
  CARD_SCHEMA,
  CUSTOM_ID,
  INTERPRETER,
  LIMITS,
  PACK_SCHEMA,
  baseDefFor,
  baseKey,
  cloneCard,
  installCustomCards,
  newCustomId,
  toCardData,
  validateCustomCard,
  validatePack,
  fxLeaves,
  type Behavior,
  type CustomCard,
  type CustomIssue,
  type CustomPack,
  type ParamSpec,
} from './custom/schema.js';
export {
  CAST_SOUNDS,
  FX_KINDS,
  FX_MARKERS,
  FX_PALETTE,
  IMPACT_SOUNDS,
  PALETTE_IDS,
  fxColorHex,
  validateFx,
  type CardFx,
  type FxColor,
  type FxKind,
  type FxLeaves,
  type MarkerId,
  type PaletteId,
} from './custom/fx.js';
export {
  BLOCK_LIMITS,
  COND_KINDS,
  COUNTS,
  ELEMENTS,
  OBJECTS,
  STATUSES,
  STEP_KINDS,
  TARGET_KINDS,
  AREA_SHAPES,
  GLOBAL_RULE_KINDS,
  GLOBAL_STATS,
  ITEM_STATS,
  V1_STATUSES,
  abilitiesOf,
  allSteps,
  needsV2,
  needsV3,
  needsV4,
  needsV6,
  requiredInterpreter,
  STEP_SINCE,
  HEX_KINDS,
  SUMMON_KINDS,
  EXPANSION_OBJECTS,
  SPIRIT_OBJECTS,
  behaviourSchools,
  EXPANSION_STEPS,
  EXPANSION_STATUSES,
  behaviourExpansions,
  type ExpansionStep,
  rangeOf,
  stepFits,
  validateBlocks,
  type Ability,
  type GlobalOnCast,
  type GlobalRuleSpec,
  type ItemBlocks,
  type ItemStat,
  type BlocksBehavior,
  type Cond,
  type CountOf,
  type Expr,
  type Step,
  type TargetSpec,
} from './custom/blocks.js';
export { blocksText, exprText } from './custom/text.js';
export { POWER_BAND, powerScore, powerWarning } from './custom/power.js';
export { REFERENCE_BLOCKS } from './custom/reference.js';
export { releaseCustomCards, scopePack } from './custom/scope.js';
export { packTextIssues, textIssue } from './custom/textFilter.js';
export { CARD_TYPES, DURATIONS, INLINE_ICONS, RANGES, SCHOOLS, TRAITS, validateCard } from './cardSchema.js';
export { englishLocale, toLocaleText, type Locale } from './locale.js';
export { addArt, ART_MANIFEST, artFor, artReleaseProblems, artUrl, assetUrl, sourceArt, type ArtEntry, type ArtManifest, type ArtSource } from './art.js';

/** Create a match and advance to the first player's Move and Cast phase. */
export function newGame(config: MatchConfig): GameState {
  return newGameFromConfig(config);
}

export { replayMatch, isReplayRecord, type ReplayRecord } from './replay.js';
export { applyScenario } from './scenario.js';
export {
  TUTORIALS,
  TutorialRun,
  checkMet,
  nextScriptedAction,
  resolveScriptAction,
  stepMissed,
  tutorialConfig,
  tutorialHuman,
  type ScriptAction,
  type ScriptCursors,
  type ScriptTurn,
  type Tutorial,
  type TutorialCheck,
  type TutorialGuard,
  type TutorialMissed,
  type TutorialTraceEntry,
  type TutorialHighlight,
  type TutorialFocus,
  type TutorialPlay,
  type TutorialPlayer,
  type TutorialStatus,
  type TutorialStep,
  type WizardScript,
} from './tutorial.js';
export {
  CLIENT_MESSAGE_TYPES,
  MAX_CLIENT_MESSAGE_BYTES,
  MIN_CLIENT_PROTOCOL,
  PATCH_PROTOCOL,
  PROTOCOL_VERSION,
  SERVER_MESSAGE_TYPES,
  checkClientMessage,
  clientProtocolOk,
  type ClientMessage as ProtocolClientMessage,
  type ClientMessageType,
  type ServerMessageType,
} from './protocol.js';
export { packUsesExpansions, packUsesSchools, packTurnsRulesOn, CUSTOM_EXTRA_TRAITS, CUSTOM_EXTRA_TYPES, CUSTOM_RANGES } from './custom/schema.js';

// The Overview, Turn structure and 3D table figures' data (wiz-war-3e3.4.4): loaded with the rules screen, not the
// first one; their text (data/locales/en.rules-figures.json) joins the rules search through FIGURE_TEXT.
import { BASE_SCHOOLS } from '@wizwar/engine';
import { registerMessages, t } from './i18n';
import type { KeyAction } from './keyNames';
import { FIGURE_TEXT } from './rulesData';
import enRulesFigures from '../../../data/locales/en.rules-figures.json';

registerMessages(enRulesFigures);

/** Overview (wiz-war-3e3.4.4): the ways to score (rules.fig.goal.<id>, beside its points) and the schools. */
export const GOAL_STEPS = [
  { id: 'treasure', points: 1 },
  { id: 'kill', points: 1 },
  { id: 'win', points: 2 },
] as const;
export const SCHOOLS = BASE_SCHOOLS;
export const schoolIcon = (school: string) => `school-${school.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** Turn structure: the steps in order (rules.fig.turn.<id> and .<id>.note); the counter window runs beside them all. */
export const TURN_STEPS = ['time', 'cast', 'draw', 'next'] as const;

/**
 * The 3D table (wiz-war-3e3.4.4): the camera presets with their key and picture (assets/rules/camera-<id>.webp, made by
 * tools/rules-shots.mjs), the numbered parts of the table picture (assets/rules/table.webp, positions in table.json),
 * and the camera controls with the keys bound to them (keymap.ts; `fixed` keys can't be rebound).
 */
export const CAMERA_PRESETS: { id: 'top' | 'angle' | 'follow' | 'first'; key: KeyAction }[] = [
  { id: 'top', key: 'viewTop' },
  { id: 'angle', key: 'viewAngle' },
  { id: 'follow', key: 'viewFollow' },
  { id: 'first', key: 'viewFirst' },
];
export const TABLE_MARKERS = ['board', 'area', 'dial', 'deck', 'discard'] as const;
export const CAMERA_CONTROLS: { id: string; keys: KeyAction[]; fixed?: string }[] = [
  { id: 'orbit', keys: [] },
  { id: 'pan', keys: ['moveUp', 'moveLeft', 'moveDown', 'moveRight'] },
  { id: 'rotate', keys: ['rotateLeft', 'rotateRight'] },
  { id: 'zoom', keys: ['zoomIn', 'zoomOut'] },
  { id: 'reset', keys: ['cameraReset'] },
  { id: 'replay', keys: ['replay'] },
  { id: 'players', keys: [], fixed: '5–9' },
];

/** A school's name (White Cantrip is in every deck, so it has no school picker label of its own). */
export const schoolLabel = (school: string) => (school === 'White Cantrip' ? t('rules.fig.cantrip') : t(`school.${school}`));

/** Every painted icon these figures show. */
export const figureIcons = () => SCHOOLS.map(schoolIcon);

FIGURE_TEXT.overview = () => [...GOAL_STEPS.map((g) => t(`rules.fig.goal.${g.id}`, { n: g.points })), ...SCHOOLS.map(schoolLabel)];
FIGURE_TEXT.turn = () => [...TURN_STEPS.flatMap((id) => [t(`rules.fig.turn.${id}`), t(`rules.fig.turn.${id}.note`)]), t('rules.fig.turn.counter')];
FIGURE_TEXT.board3d = () => [...TABLE_MARKERS.map((m) => t(`rules.fig.table.${m}`)), ...CAMERA_CONTROLS.flatMap((c) => [t(`rules.fig.controls.${c.id}`), t(`rules.fig.controls.${c.id}.how`)])];

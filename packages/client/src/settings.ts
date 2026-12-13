// Player settings (wiz-war-3e3.14.1, specs/007-ui-redesign): one typed, versioned store kept in localStorage on this
// device. Each setting has a default and a check; URL parameters (?quality=, ?focus=, ?paint=, ?table=, ?cards=, ?lang=, the
// focus tuning) override a setting for this page load only and are never saved. The old scattered keys
// (wizwar.table, wizwar.cards, ...) are read once, moved in, and removed.
import { useSyncExternalStore } from 'react';
import { checkKeys, type KeyAction } from './keyNames';

export const STORAGE_KEY = 'wizwar.settings';
export const SETTINGS_VERSION = 3;

export type SettingsTab = 'graphics' | 'audio' | 'gameplay' | 'accessibility' | 'language' | 'controls' | 'offline' | 'privacy';
export const SETTINGS_TABS: SettingsTab[] = ['graphics', 'audio', 'gameplay', 'accessibility', 'language', 'controls', 'offline', 'privacy'];

export const QUALITIES = ['auto', 'low', 'high'] as const;
export const FOCUS_SETTINGS = ['default', 'off', 'spotlight', 'vignette', 'vignette-layer'] as const;
export const TABLE_WOOD_SETTINGS = ['oak', 'walnut', 'inlay'] as const;
export const CARD_ARTS = ['drawn', 'scans'] as const;
/** painterly looks (wiz-war-8ew.48): a post-process over the 3D scene; low quality always draws Off */
export const PAINT_LOOKS = ['off', 'kuwahara', 'paper', 'toon', 'watercolour', 'hybrid'] as const;
/** the tutorial guides (wiz-war-3e3.4.2.9.3): the Star sage and the Moon aunt; each is a model and a voice set */
export const GUIDES = ['guide', 'guide-moon'] as const;
export type GuideId = (typeof GUIDES)[number];
export const AUDIO_BUSES = ['master', 'music', 'sfx', 'voice', 'ambience'] as const;
export type AudioBus = (typeof AUDIO_BUSES)[number];

const oneOf =
  <T extends string>(list: readonly T[]) =>
  (v: unknown): T | undefined =>
    (list as readonly unknown[]).includes(v) ? (v as T) : undefined;
const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined);
const finiteOrNull = (v: unknown): number | null | undefined => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const unitOrNull = (v: unknown): number | null | undefined => (v === null ? null : unit(v));
const tagOrNull = (v: unknown): string | null | undefined => (v === null ? null : typeof v === 'string' && /^[a-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(v) ? v : undefined);
const fromText = (v: string) => (v === '' ? undefined : Number(v));
const range = (lo: number, hi: number) => (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);

export const EFFECTS_DETAIL = ['full', 'reduced', 'minimal'] as const;
export const DENSITIES = ['low', 'normal', 'high'] as const;
export const PROP_DENSITIES = ['off', 'low', 'normal', 'high'] as const;
export const FPS_CAPS = ['30', '60', 'unlimited'] as const;
export const RESOLUTIONS = ['auto', '0.75', '1', '1.5', '2'] as const;
export const ANIM_SPEEDS = ['normal', 'fast', 'faster'] as const;
/** Settings → Gameplay animation speed as a clock multiplier: the 3D scene clock (Camera3D) and the 2D UI (ui/motion.ts). */
export const ANIM_SPEED = { normal: 1, fast: 1.5, faster: 2 } as const;
export const TEXT_SIZES = ['100', '115', '130', '150'] as const;
export const TEAM_PALETTES = ['standard', 'colourBlind'] as const;
/** team patterns (wiz-war-ce5): auto shows them with the colour-blind team colours */
export const TEAM_PATTERNS = ['auto', 'off', 'on'] as const;
export const SR_VERBOSITY = ['full', 'brief'] as const;
export const TAP_TOLERANCES = ['small', 'normal', 'large'] as const;
export const LEFT_DRAG = ['rotate', 'pan'] as const;
export const CAPTION_MODES = ['always', 'unvoiced'] as const;
export const CAMERA_VIEWS = ['last', 'angle', 'top', 'follow', 'first'] as const;

interface Def<T> {
  tab: SettingsTab;
  default: T;
  check: (v: unknown) => T | undefined;
  /** the URL parameter that overrides it for this page load */
  param?: string;
  /** turns the URL text into a value for check() (strings pass through) */
  parse?: (v: string) => unknown;
}
const def = <T>(d: Def<T>) => d;
/** The ambience bus default (wiz-war-gvg: was 1, the beds sat too far forward). */
export const AMBIENCE_DEFAULT = 0.6;
/** The music bus default (wiz-war-gvg: was 1, a little lower). */
export const MUSIC_DEFAULT = 0.8;

const audioDefs = Object.fromEntries(
  AUDIO_BUSES.flatMap((b) => [
    [`audio.${b}`, def<number>({ tab: 'audio', default: b === 'master' ? 0.8 : b === 'ambience' ? AMBIENCE_DEFAULT : b === 'music' ? MUSIC_DEFAULT : 1, check: unit })],
    [`audio.${b}Muted`, def<boolean>({ tab: 'audio', default: false, check: bool })],
  ]),
) as { [K in `audio.${AudioBus}`]: Def<number> } & { [K in `audio.${AudioBus}Muted`]: Def<boolean> };

export const SETTINGS = {
  /** auto: weak devices start low and others drop to low when the frame rate sags */
  'graphics.quality': def({ tab: 'graphics', default: 'auto' as (typeof QUALITIES)[number], check: oneOf(QUALITIES), param: 'quality' }),
  /** table focus mode; 'default' follows FocusLight's default */
  'graphics.focus': def({ tab: 'graphics', default: 'default' as (typeof FOCUS_SETTINGS)[number], check: oneOf(FOCUS_SETTINGS), param: 'focus' }),
  /** focus fade tuning (no menu control); null follows focusShader's defaults */
  'graphics.focusStart': def<number | null>({ tab: 'graphics', default: null, check: finiteOrNull, param: 'focusStart', parse: fromText }),
  'graphics.focusWidth': def<number | null>({ tab: 'graphics', default: null, check: finiteOrNull, param: 'focusWidth', parse: fromText }),
  'graphics.focusCurve': def<number | null>({ tab: 'graphics', default: null, check: finiteOrNull, param: 'focusCurve', parse: fromText }),
  'graphics.table': def({ tab: 'graphics', default: 'oak' as (typeof TABLE_WOOD_SETTINGS)[number], check: oneOf(TABLE_WOOD_SETTINGS), param: 'table' }),
  'graphics.cardArt': def({ tab: 'graphics', default: 'drawn' as (typeof CARD_ARTS)[number], check: oneOf(CARD_ARTS), param: 'cards' }),
  /** the painterly look (Owyn: Hybrid by default); ?paint= overrides it for the page, unknown values read as off */
  'graphics.paint': def({
    tab: 'graphics',
    default: 'hybrid' as (typeof PAINT_LOOKS)[number],
    check: oneOf(PAINT_LOOKS),
    param: 'paint',
    parse: (v) => ((PAINT_LOOKS as readonly string[]).includes(v) ? v : 'off'),
  }),
  'graphics.autoReplay': def({ tab: 'graphics', default: false, check: bool }),
  /** off: no shadow maps even on high quality (applies to the next 3D board) */
  'graphics.shadows': def({ tab: 'graphics', default: true, check: bool }),
  /** full; reduced: no painted flipbook sheets; minimal: the low-quality effects (no flashes or shake, few particles) */
  'graphics.effects': def({ tab: 'graphics', default: 'full' as (typeof EFFECTS_DETAIL)[number], check: oneOf(EFFECTS_DETAIL) }),
  'graphics.particles': def({ tab: 'graphics', default: 'normal' as (typeof DENSITIES)[number], check: oneOf(DENSITIES) }),
  /** the artifact piles round the table (their budget) */
  'graphics.tableProps': def({ tab: 'graphics', default: 'normal' as (typeof PROP_DENSITIES)[number], check: oneOf(PROP_DENSITIES) }),
  'graphics.fpsCap': def({ tab: 'graphics', default: 'unlimited' as (typeof FPS_CAPS)[number], check: oneOf(FPS_CAPS) }),
  /** the device pixel ratio cap; auto: 1 on low quality, up to 1.5 otherwise */
  'graphics.resolution': def({ tab: 'graphics', default: 'auto' as (typeof RESOLUTIONS)[number], check: oneOf(RESOLUTIONS) }),
  /** off: the 2D board only (no WebGL) */
  'graphics.board3d': def({ tab: 'graphics', default: true, check: bool }),
  /** the 3D camera view a match starts in; last: the one used last */
  'graphics.cameraView': def({ tab: 'graphics', default: 'last' as (typeof CAMERA_VIEWS)[number], check: oneOf(CAMERA_VIEWS) }),
  'graphics.cameraShake': def({ tab: 'graphics', default: true, check: bool }),
  /** first-person look: radians per pixel multiplier */
  'graphics.lookSensitivity': def({ tab: 'graphics', default: 1, check: range(0.25, 3) }),
  'graphics.invertLook': def({ tab: 'graphics', default: false, check: bool }),
  ...audioDefs,
  /** a hidden tab goes quiet (the audio context suspends) */
  'audio.muteHidden': def({ tab: 'audio', default: true, check: bool }),
  /** off: no ambience beds at all (nothing streams); mute keeps them loaded but silent */
  'audio.ambienceOn': def({ tab: 'audio', default: true, check: bool }),
  /** the tutorial guide's voiced lines (captions show either way) */
  'audio.tutorialVoice': def({ tab: 'audio', default: true, check: bool }),
  /** voice captions: always, or only when a line isn't voiced */
  'audio.captions': def({ tab: 'audio', default: 'always' as (typeof CAPTION_MODES)[number], check: oneOf(CAPTION_MODES) }),
  /** who teaches the tutorials; ?guide= picks one for this page */
  'gameplay.guide': def({ tab: 'gameplay', default: 'guide' as GuideId, check: oneOf(GUIDES), param: 'guide' }),
  /** ask first before ending Move and Cast with moves or plays left (wiz-war-3e3.2) */
  'gameplay.confirmEnd': def({ tab: 'gameplay', default: false, check: bool }),
  /** ask first before casting a spell */
  'gameplay.confirmCast': def({ tab: 'gameplay', default: false, check: bool }),
  /** mark the squares your wizard can move to */
  'gameplay.showMoves': def({ tab: 'gameplay', default: true, check: bool }),
  /** the short how-to lines in the game's panels */
  'gameplay.hints': def({ tab: 'gameplay', default: true, check: bool }),
  /** the 3D scene clock: every clip and effect runs faster */
  'gameplay.animSpeed': def({ tab: 'gameplay', default: 'normal' as (typeof ANIM_SPEEDS)[number], check: oneOf(ANIM_SPEEDS) }),
  /** the ticks in the last seconds of a timed choice */
  'gameplay.timerWarnings': def({ tab: 'gameplay', default: true, check: bool }),
  /** the board debug overlay (BoardDebug.tsx, wiz-war-3e3.6); ?debug turns it on for the page */
  'gameplay.debugBoard': def({ tab: 'gameplay', default: false, check: bool, param: 'debug', parse: (v) => v !== '0' && v !== 'false' }),
  'accessibility.reduceMotion': def({ tab: 'accessibility', default: false, check: bool }),
  'accessibility.highContrast': def({ tab: 'accessibility', default: false, check: bool }),
  /** the tutor's talk bubble stays open after its line (wiz-war-49z) */
  'accessibility.keepBubble': def({ tab: 'accessibility', default: false, check: bool }),
  /** percent of the browser's text size (scales every rem-based UI token) */
  'accessibility.textSize': def({ tab: 'accessibility', default: '100' as (typeof TEXT_SIZES)[number], check: oneOf(TEXT_SIZES) }),
  'accessibility.teamColours': def({ tab: 'accessibility', default: 'standard' as (typeof TEAM_PALETTES)[number], check: oneOf(TEAM_PALETTES) }),
  /** stripes, dots, chevrons... on team rings, tokens and swatches, so teams differ by more than colour */
  'accessibility.teamPatterns': def({ tab: 'accessibility', default: 'auto' as (typeof TEAM_PATTERNS)[number], check: oneOf(TEAM_PATTERNS), param: 'patterns' }),
  /** brief: the game log and camera changes aren't read out as they happen */
  'accessibility.srVerbosity': def({ tab: 'accessibility', default: 'full' as (typeof SR_VERBOSITY)[number], check: oneOf(SR_VERBOSITY) }),
  /** changed key bindings only (keymap.ts) */
  'controls.keys': def<Partial<Record<KeyAction, string[]>>>({ tab: 'controls', default: {}, check: checkKeys }),
  /** how far a press may wander and still be a click (not a drag) */
  'controls.tapTolerance': def({ tab: 'controls', default: 'normal' as (typeof TAP_TOLERANCES)[number], check: oneOf(TAP_TOLERANCES) }),
  /** 3D orbit and pan speed for drags */
  'controls.dragSpeed': def({ tab: 'controls', default: 1, check: range(0.5, 2) }),
  /** what a left (or one-finger) drag does on the 3D board; the other button does the other */
  'controls.leftDrag': def({ tab: 'controls', default: 'rotate' as (typeof LEFT_DRAG)[number], check: oneOf(LEFT_DRAG) }),
  /** null: English until chosen (or the profile's language) */
  'language.locale': def<string | null>({ tab: 'language', default: null, check: tagOrNull, param: 'lang' }),
  'privacy.telemetry': def({ tab: 'privacy', default: true, check: bool }),
  /** anonymous gameplay and UX events (wiz-war-zkq); also off with telemetry off, GPC or DNT */
  'privacy.analytics': def({ tab: 'privacy', default: true, check: bool }),
  /** trace sampling ratio for this browser; null uses the build's */
  'privacy.telemetrySample': def<number | null>({ tab: 'privacy', default: null, check: unitOrNull }),
};

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K]['default'];
export type Settings = { [K in SettingKey]: SettingValue<K> };
const KEYS = Object.keys(SETTINGS) as SettingKey[];

export function defaults(): Settings {
  return Object.fromEntries(KEYS.map((k) => [k, SETTINGS[k].default])) as Settings;
}

export interface Storage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  key?(i: number): string | null;
  readonly length?: number;
}

/** The old keys this store replaces (version 0), with how each maps in. */
const LEGACY: [string, SettingKey, (v: string) => unknown][] = [
  ['wizwar.table', 'graphics.table', (v) => v],
  ['wizwar.cards', 'graphics.cardArt', (v) => v],
  ['wizwar.autoReplay', 'graphics.autoReplay', (v) => v === '1'],
  ['wizwar.reduceMotion', 'accessibility.reduceMotion', (v) => v === '1'],
  ['wizwar.lang', 'language.locale', (v) => v],
  ['wizwar.telemetry', 'privacy.telemetry', (v) => v !== 'off'],
  ['wizwar.telemetry.sample', 'privacy.telemetrySample', (v) => fromText(v)],
];

function storageKeys(s: Storage): string[] {
  const out: string[] = [];
  try {
    if (typeof s.length === 'number' && s.key) for (let i = 0; i < s.length; i++) out.push(s.key(i)!);
    else out.push(...Object.keys(s));
  } catch {
    // storage blocked
  }
  return out;
}

/** Version 0 (no saved settings): read the old keys once, then remove them and the old effect-version picks. */
function fromLegacy(s: Storage): Partial<Record<SettingKey, unknown>> {
  const out: Partial<Record<SettingKey, unknown>> = {};
  for (const [old, key, map] of LEGACY) {
    const v = s.getItem(old);
    if (v === null) continue;
    out[key] = map(v);
    s.removeItem(old);
  }
  // the Library's old effect-version picks (wiz-war-txh.9.15, now settled)
  for (const k of storageKeys(s)) if (k.startsWith('wizwar.fxVariant.')) s.removeItem(k);
  return out;
}

/** Saved values brought up to the current version and checked (unknown or bad values fall back to the default). */
export function migrate(raw: unknown, s?: Storage): Settings {
  let values: Record<string, unknown>;
  const saved = raw as { v?: number; values?: Record<string, unknown> } | null;
  if (!saved || typeof saved !== 'object' || typeof saved.v !== 'number') values = s ? fromLegacy(s) : {};
  else values = { ...(saved.values ?? {}) };
  const v = typeof saved?.v === 'number' ? saved.v : 0;
  // version 2 (wiz-war-3e3.4.2.9.3) adds the tutorial guide: everyone who had settings before keeps the Star sage
  // who taught them
  if (v < 2) values['gameplay.guide'] ??= 'guide';
  // version 3 (wiz-war-gvg) lowers the ambience and music defaults: a volume still at the old default moves to the new one,
  // one the player chose is kept
  if (v < 3 && values['audio.ambience'] === 1) values['audio.ambience'] = AMBIENCE_DEFAULT;
  if (v < 3 && values['audio.music'] === 1) values['audio.music'] = MUSIC_DEFAULT;
  // future versions: if (v < 3) { ...rename or reshape values... }
  const out = defaults() as Record<SettingKey, unknown>;
  for (const k of KEYS) {
    const v = SETTINGS[k].check(values[k]);
    if (v !== undefined) out[k] = v;
  }
  return out as Settings;
}

/** URL overrides for this page load (bad values are ignored). */
export function overridesFrom(search: string): Partial<Settings> {
  const q = new URLSearchParams(search);
  const out: Partial<Record<SettingKey, unknown>> = {};
  for (const k of KEYS) {
    const d: Def<unknown> = SETTINGS[k];
    const raw = d.param ? q.get(d.param) : null;
    if (raw === null) continue;
    const v = d.check(d.parse ? d.parse(raw) : raw);
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out as Partial<Settings>;
}

export interface SettingsStore {
  get<K extends SettingKey>(k: K): SettingValue<K>;
  /** the saved value, ignoring URL overrides */
  saved<K extends SettingKey>(k: K): SettingValue<K>;
  overridden(k: SettingKey): boolean;
  /** the value this page started with (for settings that apply after a reload) */
  atLoad<K extends SettingKey>(k: K): SettingValue<K>;
  /** saves the value (and drops this page's URL override for it) */
  set<K extends SettingKey>(k: K, v: SettingValue<K>): void;
  reset(tab?: SettingsTab): void;
  subscribe(fn: () => void): () => void;
  /** changes so far, for useSyncExternalStore */
  version(): number;
}

export function createSettingsStore(storage: Storage | null, search = ''): SettingsStore {
  let values: Settings;
  try {
    const text = storage?.getItem(STORAGE_KEY) ?? null;
    let raw: unknown = null;
    try {
      raw = text ? JSON.parse(text) : null;
    } catch {
      raw = null;
    }
    values = migrate(raw, storage ?? undefined);
  } catch {
    values = defaults();
  }
  const overrides: Partial<Settings> = overridesFrom(search);
  const start: Settings = { ...values, ...overrides };
  const listeners = new Set<() => void>();
  let changes = 0;
  const save = () => {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify({ v: SETTINGS_VERSION, values }));
    } catch {
      // storage blocked: settings last for this page only
    }
  };
  const changed = () => {
    changes++;
    save();
    for (const l of [...listeners]) l();
  };
  // write the migrated form back at once, so the old keys are read only once
  if (storage) save();
  return {
    get: (k) => (k in overrides ? overrides[k]! : values[k]),
    saved: (k) => values[k],
    overridden: (k) => k in overrides,
    atLoad: (k) => start[k],
    set(k, v) {
      const ok = SETTINGS[k].check(v);
      if (ok === undefined) return;
      delete overrides[k];
      values = { ...values, [k]: ok };
      changed();
    },
    reset(tab) {
      const d = defaults();
      for (const k of KEYS)
        if (!tab || SETTINGS[k].tab === tab) {
          (values as Record<SettingKey, unknown>)[k] = d[k];
          delete overrides[k];
        }
      values = { ...values };
      changed();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    version: () => changes,
  };
}

let store: SettingsStore | null = null;
/** This device's settings (made on first use). */
export function settings(): SettingsStore {
  if (!store) {
    let ls: Storage | null;
    try {
      ls = typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      ls = null;
    }
    store = createSettingsStore(ls, typeof location === 'undefined' ? '' : location.search);
  }
  return store;
}

/** Use a fresh store (tests). */
export function resetSettingsStore(s: SettingsStore | null = null): void {
  store = s;
}

export const getSetting = <K extends SettingKey>(k: K): SettingValue<K> => settings().get(k);
export const setSetting = <K extends SettingKey>(k: K, v: SettingValue<K>): void => settings().set(k, v);

/** A setting's current value, re-rendering when it changes, and its setter. */
export function useSetting<K extends SettingKey>(k: K): [SettingValue<K>, (v: SettingValue<K>) => void] {
  const s = settings();
  const v = useSyncExternalStore(
    s.subscribe,
    () => s.get(k),
    () => s.get(k),
  );
  return [v, (x) => s.set(k, x)];
}

/** Re-render on any settings change (the menu). */
export function useSettings(): SettingsStore {
  const s = settings();
  useSyncExternalStore(s.subscribe, s.version, s.version);
  return s;
}

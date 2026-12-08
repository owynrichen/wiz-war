// Team patterns (wiz-war-ce5): each team colour also has a pattern, so players who can't tell the colours apart can
// tell the teams apart by shape. Settings → Accessibility → Team patterns: off, on, or auto (on with the colour-blind
// friendly team colours). One 16-unit tile per pattern, as SVG path data, drawn three ways: an SVG <pattern> on the
// 2D board, a CSS background on swatches and portraits, and a canvas texture on the 3D rings (Path2D takes the same
// path data). The tiles are coarse so they still read at phone size and in the top-down renders.
import { useSyncExternalStore } from 'react';
import { getSetting, settings } from './settings';

export const PATTERN_KINDS = ['stripes', 'dots', 'chevrons', 'checks', 'crosses'] as const;
export type PatternKind = (typeof PATTERN_KINDS)[number];

/** the team colour's pattern (the engine's colour names) */
export const PATTERN_OF: Record<string, PatternKind> = {
  red: 'stripes',
  blue: 'dots',
  green: 'chevrons',
  yellow: 'checks',
  purple: 'crosses',
};

export const TILE = 16;
/** each pattern's ink on a TILE x TILE tile (it repeats seamlessly) */
export const TILE_PATH: Record<PatternKind, string> = {
  stripes: 'M0 0H5L16 11V16H11L0 5Z M11 0H16V5Z M0 11L5 16H0Z',
  dots: 'M1 4.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z M9 12.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z',
  chevrons: 'M0 5L8 0L16 5V10L8 5L0 10Z',
  checks: 'M0 0H8V8H0Z M8 8H16V16H8Z',
  crosses: 'M5.5 1.5H10.5V5.5H14.5V10.5H10.5V14.5H5.5V10.5H1.5V5.5H5.5Z',
};

export function patternFor(colour: string): PatternKind | null {
  return PATTERN_OF[colour] ?? null;
}

/** Whether patterns show, from the two settings. */
export function patternsOn(mode = getSetting('accessibility.teamPatterns'), palette = getSetting('accessibility.teamColours')): boolean {
  return mode === 'on' || (mode === 'auto' && palette === 'colourBlind');
}

/** patternsOn(), re-rendering when either setting changes */
export function usePatternsOn(): boolean {
  const s = settings();
  return useSyncExternalStore(
    s.subscribe,
    () => patternsOn(),
    () => patternsOn(),
  );
}

/** The pattern's ink over a team colour: dark on light colours, light on dark ones, so it contrasts either way. */
export function inkFor(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return 'rgba(0,0,0,0.6)';
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.75)';
}

/** The pattern's ink as a CSS image (url(...)), or undefined with patterns off or an unknown colour. */
export function patternImage(colour: string, hex: string, on = patternsOn()): string | undefined {
  const kind = on ? patternFor(colour) : null;
  if (!kind) return undefined;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TILE} ${TILE}"><path fill="${inkFor(hex)}" d="${TILE_PATH[kind]}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** A CSS background (the colour with its pattern over it) for swatches and dots. */
export function patternBackground(colour: string, hex: string, on = patternsOn(), size = 8): { background: string } {
  const img = patternImage(colour, hex, on);
  return { background: img ? `${img} 0 0 / ${size}px ${size}px repeat, ${hex}` : hex };
}

/** The SVG <pattern> id for a team colour (TeamPatternDefs defines them). */
export const patternId = (colour: string) => `team-pattern-${colour}`;

// specs/007-ui-redesign FR-001: colours and motion timings come from the design tokens (src/ui/tokens.css) only.
// Older code is allow-listed with its current count so the number can only go down (wiz-war-830.7.5.6 moves the
// screens onto the tokens); the 3D scene, canvas drawing and effects stay allow-listed (their colours are data).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../src');
const TOKENS = 'ui/tokens.css';

/** Literal colours (hex, rgb(), hsl()) and, in CSS, non-zero durations, outside comments. */
export function literals(source: string, css: boolean): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const out = [...code.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)].map((m) => m[0]);
  if (css) for (const m of code.matchAll(/(?<![\w.#-])(\d*\.?\d+)m?s\b/g)) if (Number(m[1]) !== 0) out.push(m[0]);
  return out;
}

// the 3D scene, canvas drawing and effect data: colours are part of the scene, not the UI (FR-001 allow-list)
const SCENE: Record<string, number> = {
  'workshop/FxStage3D.tsx': 4, // the 3D Workshop stage's backdrop, floor and two figures
  'AuraFx.tsx': 8,
  'FocusLight.tsx': 1,
  'Board3D.tsx': 45, // +3: the creature stand-in's body, horns and acting ring (Bestial Forces); +1 the Genie's attack flash; +1 the Wall of Shadow stand-in
  'Cues3D.tsx': 3,
  'cardRender.ts': 51, // +5: the Custom and Variant badges and the variant frame (specs/012-card-creator); +3: the Malefic Curses schools' colours; +1: Mythology's colour; +1: Grimoire's; +2: Totem's and Draconic's; +1: the Draconic fire core (wiz-war-pjh.8)
  'FeedbackFx.tsx': 13,
  'Fx2D.tsx': 8,
  // the Classic Grimoire's 2D effect signs and seam marker motion: effect colours and timings (wiz-war-420k.18)
  'fx2dGrimoire.css': 28,
  'Fx3D.tsx': 7,
  'FxProjectiles.tsx': 14,
  'GuideWizard.tsx': 3,
  'Label3D.tsx': 4,
  'LibraryPreview3D.tsx': 20,
  'LifeAbsorbFx.tsx': 6,
  'modelPrep.ts': 2,
  'pieceModels.ts': 18,
  'Pieces3D.tsx': 8,
  'portalColors.ts': 5,
  'seamPortals.ts': 3, // the Classic Grimoire's seam portal colours (blue, gold, closed)
  'SectorSpin3D.tsx': 1,
  'SpellFx.tsx': 70, // +4: the Classic Grimoire effects' veil, mirror and face (wiz-war-420k.18)
  'spellFxData.ts': 100, // +3: the Malefic Curses schools' effect colours; +1: Mythology's; +1: Grimoire's, and the Shadowstone's glow; +7: Grimoire's effect colours (wiz-war-420k.18); +2: Totem's and Draconic's; +1: the Draconic fire core (wiz-war-pjh.8)
  'Spells3D.tsx': 17,
  'TableDressing.tsx': 1,
  'TablePiles.tsx': 6,
  // the developer board debug overlay's diagnostic palette (wiz-war-3e3.6): never shown to players
  // the big die's stand-in until its model loads (wiz-war-v0yq)
  'DiceRoll3D.tsx': 3,
  'BoardDebug.tsx': 1,
  'boardDebug.css': 23,
  'teamColours.ts': 11,
  'teamPatterns.ts': 3, // the pattern ink, dark or light over a team colour (wiz-war-ce5)
  'TeamRing3D.tsx': 1,
  'Tabletop3D.tsx': 13,
  'Walls3D.tsx': 21,
  // the board stone a custom effect colour is checked against, and the colour maths (specs/016-workshop-improvements)
  'workshop/fxChoices.ts': 4,
};
// TODO(wiz-war-830.7.5.6): legacy screens, still on hard-coded values. Lower these as screens move to the tokens.
// styles.css was split (first screen vs the lazy chunks); its legacy literals moved with the rules (139 in total)
const LEGACY: Record<string, number> = {
  'styles.css': 0,
  'play.css': 96,
  'library.css': 7,
  'lookPicker.css': 0,
  'Board.tsx': 25,
  'LookPicker.tsx': 2,
};

const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => f.replace(/\\/g, '/'))
  .filter((f) => /\.(css|tsx?)$/.test(f) && f !== TOKENS);
const counts = Object.fromEntries(files.map((f) => [f, literals(readFileSync(join(SRC, f), 'utf8'), f.endsWith('.css')).length]));

describe('design tokens (FR-001)', () => {
  it('finds literal colours and durations', () => {
    expect(literals('a { color: #fff; transition: opacity 120ms, x .3s; animation-delay: 0ms }', true)).toEqual(['#fff', '120ms', '.3s']);
    expect(literals('/* #abc 1s */ a { color: var(--ui-ink); background: rgba(0,0,0,.5) }', true)).toEqual(['rgba(']);
    expect(literals("const c = '#c89a42'; // #fff\nconst u = 'https://x/#y'; setTimeout(f, 300);", false)).toEqual(['#c89a42']);
  });

  it('the shared components use tokens only', () => {
    const ui = files.filter((f) => f.startsWith('ui/'));
    expect(ui.length).toBeGreaterThan(5);
    expect(Object.fromEntries(ui.map((f) => [f, counts[f]]).filter(([, n]) => n))).toEqual({});
  });

  it('no new literals elsewhere (the allow-list only goes down)', () => {
    const allowed = { ...SCENE, ...LEGACY };
    const over = files.filter((f) => counts[f] > (allowed[f] ?? 0)).map((f) => `${f}: ${counts[f]} literal(s), allowed ${allowed[f] ?? 0}`);
    expect(over).toEqual([]);
    const todo = Object.keys(LEGACY).reduce((n, f) => n + (counts[f] ?? 0), 0);
    console.log(`FR-001: ${todo} legacy literal(s) left to move onto the tokens (wiz-war-830.7.5.6)`);
  });

  it('reduced motion zeroes every duration token', () => {
    const css = readFileSync(join(SRC, TOKENS), 'utf8');
    // every duration is a base times --ui-anim-scale, and both reduced-motion blocks set the scale to 0 (motion.test.ts)
    const durations = [...css.matchAll(/--ui-dur-[\w-]+:\s*([^;]+);/g)].map((m) => m[1]);
    expect(durations.length).toBeGreaterThan(3);
    for (const d of durations) expect(d).toMatch(/^calc\(\d+ms \* var\(--ui-anim-scale\)\)$/);
    for (const block of [/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/, /:root\[data-reduce-motion\][^{]*\{([\s\S]*?)\n\}/]) {
      expect(css.match(block)![1]).toContain('--ui-anim-scale: 0;');
    }
  });

  it('every button state shares one painted base and differs only by filters that interpolate', () => {
    const tokens = readFileSync(join(SRC, TOKENS), 'utf8');
    const ui = readFileSync(join(SRC, 'ui/ui.css'), 'utf8');
    // one button image, no per-state paintings
    expect(tokens.match(/--ui-img-btn[\w-]*:/g)?.filter((x) => x !== '--ui-img-btn-cap:')).toEqual(['--ui-img-btn:', '--ui-img-btn:']);
    expect(ui.match(/\.ui-btn[^{]*\{[^}]*border-image-source/g)).toBeNull();
    // the same filter functions, in the same order, in every state
    const fns = (name: string) => tokens.match(new RegExp(`${name}: ([^;]+);`))![1].match(/[a-z-]+(?=\()/g);
    const rest = fns('--ui-btn-filter');
    for (const s of ['hover', 'pressed', 'disabled']) expect(fns(`--ui-btn-filter-${s}`), s).toEqual(rest);
  });
});

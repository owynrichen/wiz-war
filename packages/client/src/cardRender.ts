// Card faces drawn from data (specs/004-card-system, wiz-war-830.7.3): one canvas renderer for the hand, previews,
// the Library and the 3D table's textures, so every view shows the same card in the player's language. Layout is
// in the printed card's units (670 x 1052) and scaled to the size asked for. Frame and icons are placeholders until
// the painted frame layers (wiz-war-830.7.9) and illustrations (wiz-war-830.7.4) are approved.
import { CARD_DEFS, type CardData } from '@wizwar/engine';
import { artFor, artUrl } from './gameArt';
import { cardName, cardRulesText, label, locale, t, textParts, traitName, type TextPart } from './i18n';

export const CARD_W = 670;
export const CARD_H = 1052;
/** The illustration window: illustrations are 1.88:1 (docs/art-pipeline.md). */
export const ART = { x: 22, y: 158, w: 626, h: 357 };
/** The rules text box. */
export const RULES = { x: 62, y: 612, w: 546, h: 318 };
const FONT = "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif";
/** Rules text sizes tried, largest first; below the last the card fails the fit check. */
// 17 and 16 only for the longest expansion cards (Prismatic Mist) in the longer test languages
export const RULES_SIZES = [34, 32, 30, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16];

export const SCHOOL_COLOUR: Record<string, string> = {
  'White Cantrip': '#c9b98f',
  Alchemy: '#c7792a',
  Conjuring: '#2f7fa8',
  Elemental: '#c0392b',
  Mentalism: '#7d3fa0',
  Mutation: '#3f8f3f',
  Thaumaturgy: '#b38b1d',
  Hexcraft: '#9c2f7a',
  Chaos: '#4a4f9c',
  Necromancy: '#3f5f55',
  Mythology: '#2c6e8f',
  Grimoire: '#6b6a2e',
  Totem: '#8a5a3c',
  Draconic: '#7a1f3d',
};

// ---------------------------------------------------------------------------------------------- text layout

export type Measure = (text: string, size: number, italic?: boolean) => number;
export interface Line {
  runs: TextPart[];
  width: number;
}
export interface Fitted {
  size: number;
  lineHeight: number;
  lines: Line[];
  /** false when even the smallest size overflows the box */
  fits: boolean;
}

/** Break rules text (with inline icons) into lines no wider than `width` at `size`; paragraphs on newlines. */
export function breakLines(text: string, width: number, size: number, measure: Measure): Line[] {
  const lines: Line[] = [];
  const icon = size * 1.05;
  for (const para of text.split('\n')) {
    let cur: TextPart[] = [];
    let w = 0;
    const space = measure(' ', size);
    for (const part of textParts(para)) {
      const tokens: TextPart[] =
        'icon' in part
          ? [part]
          : part.text
              .split(/\s+/)
              .filter(Boolean)
              .map((t) => ({ text: t }));
      for (const tok of tokens) {
        const tw = 'icon' in tok ? icon : measure(tok.text, size);
        const add = (cur.length ? space : 0) + tw;
        if (cur.length && w + add > width) {
          lines.push({ runs: cur, width: w });
          cur = [tok];
          w = tw;
        } else {
          cur.push(tok);
          w += add;
        }
      }
    }
    lines.push({ runs: cur, width: w });
  }
  return lines;
}

/** The largest size at which the rules text fits the box. */
export function fitRules(text: string, measure: Measure, box = RULES): Fitted {
  for (const size of RULES_SIZES) {
    const lineHeight = size * 1.22;
    const lines = breakLines(text, box.w, size, measure);
    if (lines.length * lineHeight <= box.h) return { size, lineHeight, lines, fits: true };
  }
  const size = RULES_SIZES[RULES_SIZES.length - 1];
  return { size, lineHeight: size * 1.22, lines: breakLines(text, box.w, size, measure), fits: false };
}

// ---------------------------------------------------------------------------------------------- drawing

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Parchment: a warm base with soft blotches, drawn deterministically from the card id. */
function parchment(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number) {
  g.fillStyle = '#e8dbb6';
  g.fillRect(x, y, w, h);
  let s = seed;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 40; i++) {
    const cx = x + rnd() * w;
    const cy = y + rnd() * h;
    const r = 20 + rnd() * 90;
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, `rgba(150, 120, 70, ${0.04 + rnd() * 0.06})`);
    grad.addColorStop(1, 'rgba(150, 120, 70, 0)');
    g.fillStyle = grad;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
}

const INK = '#2a2118';

function rangeIcon(g: CanvasRenderingContext2D, kind: string, cx: number, cy: number, r: number) {
  g.save();
  g.strokeStyle = INK;
  g.fillStyle = INK;
  g.lineWidth = r * 0.14;
  if (kind === 'los') {
    // an eye
    g.beginPath();
    g.moveTo(cx - r, cy);
    g.quadraticCurveTo(cx, cy - r * 0.9, cx + r, cy);
    g.quadraticCurveTo(cx, cy + r * 0.9, cx - r, cy);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'anywhere') {
    // a crosshair
    g.beginPath();
    g.arc(cx, cy, r * 0.7, 0, Math.PI * 2);
    g.moveTo(cx - r, cy);
    g.lineTo(cx + r, cy);
    g.moveTo(cx, cy - r);
    g.lineTo(cx, cy + r);
    g.stroke();
  } else if (kind === 'sector') {
    // same sector (Malefic Curses): a crosshair in a square frame
    g.strokeRect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
    g.beginPath();
    g.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    g.moveTo(cx - r * 0.7, cy);
    g.lineTo(cx + r * 0.7, cy);
    g.moveTo(cx, cy - r * 0.7);
    g.lineTo(cx, cy + r * 0.7);
    g.stroke();
  } else if (kind === 'caster') {
    // a wizard: hat and shoulders
    g.beginPath();
    g.moveTo(cx, cy - r);
    g.lineTo(cx + r * 0.45, cy - r * 0.15);
    g.lineTo(cx - r * 0.45, cy - r * 0.15);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(cx, cy + r * 0.05, r * 0.26, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(cx, cy + r * 0.85, r * 0.7, r * 0.45, 0, Math.PI, 0);
    g.fill();
  } else {
    // adjacent: a curved arrow round a dot
    g.beginPath();
    g.arc(cx, cy, r * 0.75, Math.PI * 0.15, Math.PI * 1.6);
    g.stroke();
    g.beginPath();
    g.moveTo(cx + r * 0.72, cy + r * 0.1);
    g.lineTo(cx + r * 0.98, cy - r * 0.35);
    g.lineTo(cx + r * 0.42, cy - r * 0.25);
    g.fill();
    g.beginPath();
    g.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** A wax seal with the card type's mark. */
function typeSeal(g: CanvasRenderingContext2D, type: string, cx: number, cy: number, r: number) {
  g.save();
  const grad = g.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  grad.addColorStop(0, '#d6453b');
  grad.addColorStop(1, '#7d1912');
  g.fillStyle = grad;
  g.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const rr = r * (1 + 0.06 * Math.sin(i * 2.7));
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.fill();
  g.strokeStyle = '#f2d3c4';
  g.fillStyle = '#f2d3c4';
  g.lineWidth = r * 0.12;
  const s = r * 0.5;
  g.beginPath();
  if (type === 'attack') {
    g.moveTo(cx - s, cy + s);
    g.lineTo(cx + s, cy - s);
    g.moveTo(cx - s * 0.4, cy - s * 0.1);
    g.lineTo(cx + s * 0.1, cy + s * 0.4);
    g.stroke();
  } else if (type === 'counter') {
    g.moveTo(cx, cy - s);
    g.lineTo(cx + s * 0.8, cy - s * 0.6);
    g.quadraticCurveTo(cx + s * 0.7, cy + s * 0.6, cx, cy + s);
    g.quadraticCurveTo(cx - s * 0.7, cy + s * 0.6, cx - s * 0.8, cy - s * 0.6);
    g.closePath();
    g.stroke();
  } else if (type === 'item') {
    g.arc(cx, cy + s * 0.2, s * 0.65, 0, Math.PI * 2);
    g.moveTo(cx - s * 0.3, cy - s * 0.5);
    g.lineTo(cx + s * 0.3, cy - s * 0.5);
    g.stroke();
  } else if (type === 'energy') {
    g.moveTo(cx + s * 0.2, cy - s);
    g.lineTo(cx - s * 0.4, cy + s * 0.1);
    g.lineTo(cx + s * 0.1, cy + s * 0.1);
    g.lineTo(cx - s * 0.2, cy + s);
    g.lineTo(cx + s * 0.5, cy - s * 0.15);
    g.lineTo(cx, cy - s * 0.15);
    g.closePath();
    g.fill();
  } else {
    // neutral: a wand
    g.moveTo(cx - s, cy + s * 0.8);
    g.lineTo(cx + s * 0.6, cy - s * 0.6);
    g.stroke();
    g.beginPath();
    g.arc(cx + s * 0.7, cy - s * 0.7, s * 0.22, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function durationIcon(g: CanvasRenderingContext2D, d: string, cx: number, cy: number, r: number) {
  g.save();
  g.strokeStyle = INK;
  g.fillStyle = INK;
  g.lineWidth = r * 0.14;
  g.beginPath();
  if (d === 'permanent') {
    // infinity
    g.moveTo(cx, cy);
    g.bezierCurveTo(cx + r * 0.5, cy - r * 0.6, cx + r, cy - r * 0.1, cx + r * 0.95, cy);
    g.bezierCurveTo(cx + r, cy + r * 0.1, cx + r * 0.5, cy + r * 0.6, cx, cy);
    g.bezierCurveTo(cx - r * 0.5, cy - r * 0.6, cx - r, cy - r * 0.1, cx - r * 0.95, cy);
    g.bezierCurveTo(cx - r, cy + r * 0.1, cx - r * 0.5, cy + r * 0.6, cx, cy);
    g.stroke();
  } else if (d === 'temporary') {
    // hourglass
    g.moveTo(cx - r * 0.55, cy - r * 0.8);
    g.lineTo(cx + r * 0.55, cy - r * 0.8);
    g.lineTo(cx - r * 0.55, cy + r * 0.8);
    g.lineTo(cx + r * 0.55, cy + r * 0.8);
    g.closePath();
    g.stroke();
  } else {
    // instant: a lightning stroke
    g.moveTo(cx + r * 0.2, cy - r);
    g.lineTo(cx - r * 0.45, cy + r * 0.1);
    g.lineTo(cx + r * 0.1, cy + r * 0.1);
    g.lineTo(cx - r * 0.25, cy + r);
    g.lineTo(cx + r * 0.55, cy - r * 0.2);
    g.lineTo(cx, cy - r * 0.2);
    g.closePath();
    g.fill();
  }
  g.restore();
}

/** The school seal: a ring in the school's colour with its initial (placeholder for the painted seals). */
function schoolSeal(g: CanvasRenderingContext2D, school: string, cx: number, cy: number, r: number, initial = true) {
  const colour = SCHOOL_COLOUR[school] ?? '#888';
  g.save();
  g.fillStyle = '#3b3a33';
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();
  const grad = g.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 2, cx, cy, r * 0.8);
  grad.addColorStop(0, '#ffffff55');
  grad.addColorStop(0.2, colour);
  grad.addColorStop(1, '#00000055');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  g.fill();
  if (initial) {
    g.fillStyle = '#fff6dc';
    g.font = `bold ${r * 0.9}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(school === 'White Cantrip' ? 'C' : school[0], cx, cy + r * 0.05);
  }
  g.restore();
}

// ---------------------------------------------------------------------------------------------- painted icons
// The painted icons, seals and card back (wiz-war-830.7.9; tools/import-icons.mjs): cut-out paintings in
// assets/cards/icons/<id>.webp. A card draws them when loaded, else the simple shapes above.

const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
export const iconId = {
  school: (school: string) => `school-${slugOf(school)}`,
  type: (type: string) => `type-${type}`,
  range: (range: string) => `range-${range}`,
  duration: (d: string) => `duration-${d}`,
  trait: (trait: string) => `trait-${slugOf(trait)}`,
  energy: () => 'energy-badge',
  back: () => 'back-card',
};
// the painted icons, bundled as content-hashed /static/ files so an updated icon is never served stale
const ICON_URLS = import.meta.glob<string>('../../../assets/cards/icons/*.webp', { query: '?url', import: 'default', eager: true });
export const hasIcon = (id: string) => !!ICON_URLS[`../../../assets/cards/icons/${id}.webp`];
export const iconUrl = (id: string) => ICON_URLS[`../../../assets/cards/icons/${id}.webp`] ?? `/assets/cards/icons/${id}.webp`;
/** Loaded painted icons by id (missing ones fall back to the drawn shapes). */
export type Icons = (id: string) => CanvasImageSource | null | undefined;

/** A painted icon centred on (cx, cy): its base filled a circle of radius 0.4 of the square, so the square is 2.5 r. */
function painted(g: CanvasRenderingContext2D, icons: Icons | undefined, id: string, cx: number, cy: number, r: number, fallback: () => void) {
  const img = icons?.(id);
  if (img) g.drawImage(img, cx - 1.25 * r, cy - 1.25 * r, 2.5 * r, 2.5 * r);
  else fallback();
}

/** Every icon a card shows. */
function iconsOf(def: CardData): string[] {
  const ids = [iconId.school(def.school), ...(def.ranges ?? []).map(iconId.range), ...(def.types ?? [def.type]).map(iconId.type), ...def.traits.map(iconId.trait)];
  if (def.duration) ids.push(iconId.duration(def.duration));
  if (def.type === 'energy' || def.energyValue != null) ids.push(iconId.energy());
  for (const m of cardRulesText(def.id).matchAll(/\{icon:([a-z]+)\}/g)) ids.push(iconId.range(m[1]));
  return ids;
}

/** Placeholder illustration: a painted wash in the school's colour, until the card's painting is approved. */
function placeholderArt(g: CanvasRenderingContext2D, def: CardData) {
  const { x, y, w, h } = ART;
  const colour = SCHOOL_COLOUR[def.school] ?? '#777';
  const grad = g.createRadialGradient(x + w * 0.5, y + h * 0.45, 10, x + w * 0.5, y + h * 0.5, w * 0.6);
  grad.addColorStop(0, colour);
  grad.addColorStop(1, '#1b1712');
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
}

function rulesText(g: CanvasRenderingContext2D, def: CardData, measure: Measure, icons?: Icons) {
  const text = cardRulesText(def.id);
  const fitted = fitRules(text, measure);
  g.fillStyle = INK;
  g.textBaseline = 'alphabetic';
  const total = fitted.lines.length * fitted.lineHeight;
  let y = RULES.y + (RULES.h - total) / 2 + fitted.size;
  const rtl = locale().direction === 'rtl';
  g.direction = rtl ? 'rtl' : 'ltr';
  for (const line of fitted.lines) {
    let x = RULES.x + (RULES.w - line.width) / 2;
    const space = measure(' ', fitted.size);
    line.runs.forEach((run, i) => {
      if (i) x += space;
      if ('icon' in run) {
        const [cx, cy, r] = [x + fitted.size * 0.52, y - fitted.size * 0.32, fitted.size * 0.5];
        painted(g, icons, iconId.range(run.icon), cx, cy, r, () => rangeIcon(g, run.icon, cx, cy, r));
        x += fitted.size * 1.05;
      } else {
        g.font = `${fitted.size}px ${FONT}`;
        g.textAlign = 'left';
        g.fillText(run.text, x, y);
        x += measure(run.text, fitted.size);
      }
    });
    y += fitted.lineHeight;
  }
  return fitted;
}

/** Draw a card face at `scale` (1 = 670 x 1052). Returns whether its rules text fits. */
const VARIANT = '#4a2f6e';

/** A ribbon across the art window's top corner: "Variant" (a sealed clone) or "Custom" (a player-made card). */
function customBadge(g: CanvasRenderingContext2D, text: string, variant: boolean) {
  g.save();
  g.translate(ART.x + ART.w - 70, ART.y + 46);
  g.rotate(Math.PI / 4);
  g.fillStyle = variant ? VARIANT : '#7a5a1e';
  g.strokeStyle = '#f3e6c4';
  g.lineWidth = 3;
  g.fillRect(-130, -22, 260, 44);
  g.strokeRect(-130, -22, 260, 44);
  g.fillStyle = '#f8f0dc';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 26;
  g.font = `bold ${size}px ${FONT}`;
  while (size > 14 && g.measureText(text.toUpperCase()).width > 170) g.font = `bold ${(size -= 2)}px ${FONT}`;
  g.fillText(text.toUpperCase(), 0, 1, 170);
  g.restore();
}

export function drawCard(g: CanvasRenderingContext2D, defId: string, art?: CanvasImageSource | null, icons?: Icons): Fitted | null {
  const def = CARD_DEFS[defId];
  if (!def) return null;
  const measure: Measure = (text, size, italic) => {
    g.font = `${italic ? 'italic ' : ''}${size}px ${FONT}`;
    return g.measureText(text).width;
  };
  // body: dark rounded frame round parchment
  g.save();
  roundRect(g, 0, 0, CARD_W, CARD_H, 34);
  // a sealed clone's frame is violet so it is never mistaken for the card it varies (specs/012-card-creator)
  g.fillStyle = def.variantOf ? VARIANT : '#26241e';
  g.fill();
  roundRect(g, 12, 12, CARD_W - 24, CARD_H - 24, 24);
  g.clip();
  parchment(
    g,
    0,
    0,
    CARD_W,
    CARD_H,
    [...def.id].reduce((a, c) => a + c.charCodeAt(0), 0),
  );
  if (def.variantOf) {
    g.fillStyle = 'rgba(110, 70, 170, 0.12)';
    g.fillRect(0, 0, CARD_W, CARD_H);
  }
  // title bar
  g.fillStyle = 'rgba(80, 64, 36, 0.12)';
  g.fillRect(12, 40, CARD_W - 24, 104);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(12, 40, CARD_W - 24, 104);
  painted(g, icons, iconId.school(def.school), 84, 92, 60, () => schoolSeal(g, def.school, 84, 92, 60));
  const ranges = def.ranges ?? [];
  // in printed order, left to right (e.g. caster, then LOS), ending at the right edge
  ranges.forEach((r, i) => {
    const x = CARD_W - 70 - (ranges.length - 1 - i) * 64;
    painted(g, icons, iconId.range(r), x, 92, 26, () => rangeIcon(g, r, x, 92, 26));
  });
  // title: small caps feel, fitted to the bar
  const name = cardName(def.id);
  let ts = 46;
  const titleW = CARD_W - 200 - ranges.length * 72;
  while (ts > 26 && measure(name.toUpperCase(), ts) > titleW) ts -= 2;
  g.fillStyle = INK;
  g.font = `${ts}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // still too wide at the smallest size (long translations): condense it horizontally to fit the bar
  g.fillText(name.toUpperCase(), 160 + titleW / 2, 94, titleW);
  // illustration window
  if (art) g.drawImage(art, ART.x, ART.y, ART.w, ART.h);
  else placeholderArt(g, def);
  g.strokeStyle = '#1b1712';
  g.lineWidth = 6;
  g.strokeRect(ART.x, ART.y, ART.w, ART.h);
  let fitted: Fitted | null = null;
  if (def.type === 'energy') {
    // energy: the value, large, on its badge
    painted(g, icons, iconId.energy(), CARD_W / 2, 750, 130, () => {});
    g.fillStyle = INK;
    g.font = `bold 240px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(def.energyValue ?? ''), CARD_W / 2, 760);
    g.font = `italic 40px ${FONT}`;
    g.fillText(label('type', 'energy'), CARD_W / 2, 900);
  } else {
    // traits with a flourish, then the rules text
    g.fillStyle = INK;
    g.font = `italic bold 30px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (def.traits.length) {
      // each trait's painted medallion (when there is one) before its name, the row centred
      const names = def.traits.map(traitName);
      const gap = 18;
      const imgs = def.traits.map((t) => icons?.(iconId.trait(t)) ?? null);
      g.font = `italic bold 30px ${FONT}`;
      const widths = names.map((n, i) => (imgs[i] ? 48 : 0) + g.measureText(n).width);
      let x = CARD_W / 2 - (widths.reduce((a, b) => a + b, 0) + gap * (names.length - 1)) / 2;
      g.textAlign = 'left';
      names.forEach((n, i) => {
        const img = imgs[i];
        if (img) g.drawImage(img, x - 5, 560 - 25, 50, 50);
        g.fillText(n, x + (img ? 48 : 0), 560);
        x += widths[i] + gap;
      });
      g.textAlign = 'center';
    }
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(140, 590);
    g.lineTo(CARD_W - 140, 590);
    g.stroke();
    g.beginPath();
    g.arc(CARD_W / 2, 590, 6, 0, Math.PI * 2);
    g.fill();
    fitted = rulesText(g, def, measure, icons);
  }
  // bottom: type seal(s) and the duration
  (def.types ?? [def.type]).forEach((t, i) => painted(g, icons, iconId.type(t), 86 + i * 92, 980, 40, () => typeSeal(g, t, 86 + i * 92, 980, 40)));
  // a spell or item that can also be spent as energy: its value on the gold badge, bottom centre
  if (def.type !== 'energy' && def.energyValue != null) {
    painted(g, icons, iconId.energy(), CARD_W / 2, 980, 38, () => {
      g.fillStyle = '#c9a24a';
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(CARD_W / 2, 980, 34, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    });
    g.fillStyle = INK;
    g.font = `bold 46px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(def.energyValue), CARD_W / 2, 983);
  }
  if (def.duration) painted(g, icons, iconId.duration(def.duration), CARD_W - 90, 980, 34, () => durationIcon(g, def.duration!, CARD_W - 90, 980, 34));
  if (def.custom) customBadge(g, t(def.variantOf ? 'card.badge.variant' : 'card.badge.custom'), !!def.variantOf);
  g.restore();
  return fitted;
}

// ---------------------------------------------------------------------------------------------- images

/** The painting for an illustration key (data/art/card-illustrations.json), as listed in the art manifest. */
export const illustrationSlug = (key: string) =>
  key
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
export function illustrationUrl(defId: string): string | null {
  const def = CARD_DEFS[defId];
  const a = def ? artFor('illustration', illustrationSlug(def.illustration)) : undefined;
  return a?.image ? artUrl(a.image, a) : null;
}

/** The painting for an illustration key itself (the Workshop's art picker lists keys no card may use). */
export function paintingUrl(key: string): string | null {
  const a = artFor('illustration', illustrationSlug(key));
  return a?.image ? artUrl(a.image, a) : null;
}

const images = new Map<string, Promise<HTMLImageElement | null>>();
/** Loads an image once (null if it fails, so the card falls back to its placeholder). */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.src = url;
      // decode() decodes off the main thread; drawing an undecoded image decoded it in the frame (wiz-war-bsx)
      img.decode().then(
        () => resolve(img),
        () => resolve(null),
      );
    });
    images.set(url, p);
  }
  return p;
}

const cache = new Map<string, Promise<string>>();
const customFaces = new Map<string, string>();
const hashText = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};

/** A card face as an image URL at `width` px (cached per card, language and size). */
export function cardFaceUrl(defId: string, width = 335): Promise<string> {
  const def0 = CARD_DEFS[defId];
  // player-made cards change while edited: their face is cached per content, and the last one per size is freed
  const key = `${defId}|${locale().locale}|${width}${def0?.custom ? `|${hashText(JSON.stringify(def0) + cardRulesText(defId))}` : ''}`;
  if (def0?.custom) {
    const slot = `${defId}|${width}`;
    const prev = customFaces.get(slot);
    if (prev && prev !== key) {
      void cache.get(prev)?.then((u) => u.startsWith('blob:') && URL.revokeObjectURL(u));
      cache.delete(prev);
    }
    customFaces.set(slot, key);
  }
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      if (typeof document !== 'undefined' && document.fonts) await document.fonts.ready;
      const art = illustrationUrl(defId);
      const def = CARD_DEFS[defId];
      const [img, ...loaded] = await Promise.all([art ? loadImage(art) : null, ...(def ? iconsOf(def) : []).map((id) => loadImage(iconUrl(id)).then((i) => [id, i] as const))]);
      const got = new Map(loaded as (readonly [string, HTMLImageElement | null])[]);
      const c = document.createElement('canvas');
      const scale = width / CARD_W;
      c.width = width;
      c.height = Math.round(CARD_H * scale);
      const g = c.getContext('2d')!;
      g.scale(scale, scale);
      drawCard(g, defId, img, (id) => got.get(id));
      // encoded off the main thread (toDataURL's PNG encode stalled a frame for each new card on the 3D table)
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
      return blob ? URL.createObjectURL(blob) : c.toDataURL('image/png');
    })();
    cache.set(key, p);
  }
  return p;
}

// ---------------------------------------------------------------------------------------------- icon bases
// Simple bases for the painted icons and card back (wiz-war-830.7.9; tools/icon-bases.mjs renders them and
// tools/paint-icons.mjs repaints them with ComfyUI): each on parchment, centred, filling most of a square.

export type IconKind = 'school' | 'type' | 'range' | 'trait' | 'duration' | 'energy' | 'back' | 'token';

/** Draw an icon's base into a size x size square (the card back into 670 x 1052 units, scaled to `size` wide). */
/** `background: false` draws the shape alone on a transparent canvas: the mask for its painting. */
export function drawIconBase(g: CanvasRenderingContext2D, kind: IconKind, key: string, size: number, opts: { background?: boolean } = {}): void {
  if (kind === 'back') {
    const s = size / CARD_W;
    g.save();
    g.scale(s, s);
    roundRect(g, 0, 0, CARD_W, CARD_H, 34);
    g.fillStyle = '#1d1a16';
    g.fill();
    roundRect(g, 24, 24, CARD_W - 48, CARD_H - 48, 22);
    g.fillStyle = '#2e2a3a';
    g.fill();
    g.strokeStyle = '#b08a3c';
    g.lineWidth = 6;
    g.stroke();
    // a labyrinth of nested squares and a rune circle at the heart
    g.lineWidth = 10;
    for (let i = 0; i < 4; i++) {
      const m = 90 + i * 55;
      g.strokeRect(m, m + 190, CARD_W - 2 * m, CARD_H - 2 * m - 380);
    }
    const cx = CARD_W / 2;
    const cy = CARD_H / 2;
    for (const r of [150, 120, 40]) {
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
    }
    for (const rot of [Math.PI / 2, -Math.PI / 2]) {
      g.beginPath();
      for (let k = 0; k <= 3; k++) {
        const a = rot + (k * 2 * Math.PI) / 3;
        g.lineTo(cx + Math.cos(a) * 120, cy - Math.sin(a) * 120);
      }
      g.stroke();
    }
    g.restore();
    return;
  }
  if (opts.background !== false) parchment(g, 0, 0, size, size, size);
  const c = size / 2;
  const r = size * 0.4;
  if (kind === 'token') tokenBase(g, key, c, r);
  else if (kind === 'school')
    schoolSeal(g, key, c, c, r, false); // no letter: the painting adds the school's motif
  else if (kind === 'type') typeSeal(g, key, c, c, r);
  else if (kind === 'range') rangeIcon(g, key, c, c, r);
  else if (kind === 'duration') durationIcon(g, key, c, c, r);
  else {
    // trait medallion / energy badge: a ringed disc left plain for the painting to fill
    g.fillStyle = kind === 'energy' ? '#c9a24a' : '#d8c79a';
    g.strokeStyle = INK;
    g.lineWidth = size * 0.03;
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.arc(c, c, r * 0.8, 0, Math.PI * 2);
    g.stroke();
  }
}

/** Bases for the 2D board tokens without a 3D model (wiz-war-830.7.6): simple shapes for the painting to follow. */
function tokenBase(g: CanvasRenderingContext2D, key: string, c: number, r: number) {
  g.save();
  g.lineJoin = 'round';
  if (key === 'wall-of-fire') {
    // a band of flame tongues across the middle
    g.fillStyle = '#e8561c';
    g.beginPath();
    g.moveTo(c - r * 1.2, c + r * 0.3);
    for (let i = 0; i <= 8; i++) {
      const x = c - r * 1.2 + (i * r * 2.4) / 8;
      g.quadraticCurveTo(x - r * 0.08, c - r * (i % 2 ? 0.55 : 0.25), x + r * 0.15, c + r * 0.3);
    }
    g.closePath();
    g.fill();
    g.fillStyle = '#ffc14d';
    g.fillRect(c - r * 1.2, c + r * 0.05, r * 2.4, r * 0.25);
  } else if (key === 'crack') {
    g.fillStyle = '#8c8a86';
    g.fillRect(c - r * 0.8, c - r * 0.8, r * 1.6, r * 1.6);
    g.strokeStyle = '#1b1712';
    g.lineWidth = r * 0.12;
    g.beginPath();
    g.moveTo(c - r * 0.6, c - r * 0.7);
    g.lineTo(c - r * 0.1, c - r * 0.15);
    g.lineTo(c - r * 0.3, c + r * 0.1);
    g.lineTo(c + r * 0.25, c + r * 0.7);
    g.stroke();
  } else if (key === 'stun') {
    g.fillStyle = '#f4c542';
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
      star(g, c + Math.cos(a) * r * 0.55, c + Math.sin(a) * r * 0.35, r * 0.28);
    }
    g.strokeStyle = '#f4c542';
    g.lineWidth = r * 0.06;
    g.beginPath();
    g.ellipse(c, c, r * 0.6, r * 0.35, 0, 0, Math.PI * 2);
    g.stroke();
  } else {
    // energy: a gold coin with a gem
    g.fillStyle = '#c9a24a';
    g.strokeStyle = INK;
    g.lineWidth = r * 0.06;
    g.beginPath();
    g.arc(c, c, r * 0.85, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#5fd0ff';
    g.beginPath();
    for (let i = 0; i < 6; i++) g.lineTo(c + Math.cos((i * Math.PI) / 3) * r * 0.35, c + Math.sin((i * Math.PI) / 3) * r * 0.35);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const k = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  g.closePath();
  g.fill();
}

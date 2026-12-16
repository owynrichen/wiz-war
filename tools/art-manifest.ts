// Generates/updates data/art/manifest.json from the card and board data.
// Existing entries keep their source/status/approval; new items start as placeholders.
// Usage: npx tsx tools/art-manifest.ts [--check]  (--check: exit 1 if the file would change, without writing)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../scripts/version.mjs';
// @ts-expect-error plain .mjs tool module without types
import { droppedEntries, guardDeletions } from './asset-guard.mjs';

interface Entry {
  id: string;
  kind: 'card' | 'board' | 'token' | 'model' | 'fx' | 'illustration' | 'ui' | 'audio';
  image: string | null;
  model?: string | null;
  audio?: string | null;
  licence?: string;
  source: 'scan' | 'procedural' | 'original';
  status: 'placeholder' | 'in-review' | 'approved';
  approval: unknown;
  rev?: string;
  from?: string;
}

/** Short content hash of an art file (also checked by tools/check-models.mjs). */
export function artRev(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);
}

const file = join(REPO_ROOT, 'data/art/manifest.json');
const existing: Entry[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).entries : [];
const keep = new Map(existing.map((e) => [`${e.kind}:${e.id}`, e]));

const fresh: Entry[] = [];
const add = (e: Entry) => fresh.push(keep.get(`${e.kind}:${e.id}`) ?? e);

// Black Cantrip (the Custom Spellbook rule, wiz-war-pjh.2) duplicates White Cantrip and is drawn with its art
for (const school of ['cantrip', 'black-cantrip', 'alchemy', 'conjuring', 'elemental', 'mentalism', 'mutation', 'thaumaturgy']) {
  const cards = JSON.parse(readFileSync(join(REPO_ROOT, `data/cards/schools/${school}.json`), 'utf8'));
  // cards are drawn by the game from their data (specs/004-card-system); a new card starts in review until its illustration is approved
  for (const c of cards) add({ id: c.id, kind: 'card', image: null, source: 'original', status: 'in-review', approval: null });
}
// expansion cards (specs/013-malefic-curses): drawn the same way, in review until their illustrations are approved
for (const f of ['expansions/hexcraft', 'expansions/chaos', 'expansions/necromancy'])
  for (const c of JSON.parse(readFileSync(join(REPO_ROOT, `data/cards/${f}.json`), 'utf8')) as { id: string }[])
    add({ id: c.id, kind: 'card', image: null, source: 'original', status: 'in-review', approval: null });
const sectors = JSON.parse(readFileSync(join(REPO_ROOT, 'data/boards/sectors.json'), 'utf8')).sectors;
// sectors.json's `image` names the publisher's scan, which isn't in the repo (art share reference/boards/,
// npm run art:fetch-reference); a new sector starts as a placeholder for its original painted floor
for (const s of sectors) add({ id: s.id, kind: 'board', image: null, source: 'procedural', status: 'placeholder', approval: null });

// 2D board tokens. A piece with a 3D model is drawn on the 2D board as that model seen from above (rendered in
// the browser, wiz-war-8ew.31), so it has no token entry of its own (the model's entry covers it; the old `from`
// stand-in entries were retired in wiz-war-3ku). These are the tokens with no 3D model: painted images or card art.
const TOKENS = ['dust-cloud', 'wall-of-fire', 'crack', 'stun', 'energy-token', 'card-back'];
for (const t of TOKENS) add({ id: t, kind: 'token', image: null, source: 'procedural', status: 'placeholder', approval: null });

// 3D models (wiz-war-8ew). The client draws a procedural stand-in until `model` points at an approved .glb.
// Naming, animation clips and budgets: docs/3d-style-guide.md
/** Cards that hide trap tokens on the board (base game: Booby Trap). */
export const TRAP_CARDS = ['booby-trap'];
export const MODELS = [
  'wizard',
  'form-big-man',
  'form-golem',
  'form-werewolf',
  'form-slime',
  'form-gnome',
  'form-mist',
  // (no 'dust-cloud': the 3D dust cloud is drawn by its effect, from the approved fx-smoke-puff sheet; its 2D token is
  // a painted image, assets/tokens/dust-cloud.webp)
  'treasure',
  'trap',
  'dropped-item',
  'rosebush',
  'thornbush',
  'stone-block',
  'tacks',
  'wall',
  'wall-cracked',
  'wall-broken',
  // the other looks of the printed walls and the column, picked per position (wiz-war-8ew.30, wall.py, column.py)
  ...['wall', 'wall-cracked', 'wall-broken', 'column'].flatMap((w) => [`${w}-b`, `${w}-c`]),
  'created-wall',
  'rubble',
  'door',
  'column',
  'portal',
  'table',
  'die',
  'life-dial',
  // the other table woods, options in the Graphics settings (wiz-war-8ew.46; oak is 'table')
  'table-walnut',
  'table-inlay',
  // table dressing (wiz-war-8ew.40, tools/blender/table_props.py)
  'prop-candle',
  'prop-coins',
  'prop-book',
  'prop-gems',
  'prop-teacup',
  'prop-dice-tray',
  'prop-scroll',
  'prop-marker',
  // magical table artifacts: one kit model, a node per artifact (wiz-war-8ew.43.1, data/art/artifact-kit.json)
  'artifacts',
  // the tutorial guide wizard (wiz-war-3e3.4.2.7, tools/blender/guide.py)
  'guide',
  // the second tutor, the Moon aunt (wiz-war-3e3.4.2.9.1, tools/blender/guide2.py)
  'guide-moon',
];
// one model per item card (dropped on the board) and per trap card (seen only by its owner)
const SCHOOL = /^(cantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy)-/;
for (const school of ['cantrip', 'alchemy', 'conjuring', 'elemental', 'mentalism', 'mutation', 'thaumaturgy']) {
  for (const c of JSON.parse(readFileSync(join(REPO_ROOT, `data/cards/schools/${school}.json`), 'utf8'))) {
    if (c.type === 'item') MODELS.push(`item-${c.id.replace(SCHOOL, '')}`);
  }
}
MODELS.push(...TRAP_CARDS.map((t) => `trap-${t}`));
// hex markers (Malefic Curses, tools/blender/hex.py): one per hex card, its id the engine's hex key (`hex-of-<name>`)
for (const c of JSON.parse(readFileSync(join(REPO_ROOT, 'data/cards/expansions/hexcraft.json'), 'utf8')) as { id: string }[]) {
  if (c.id.startsWith('hexcraft-hex-of-')) MODELS.push(c.id.replace('hexcraft-', ''));
}
// Chaos and Necromancy creations (tools/blender/mc_props.py): Prismatic Mist is drawn on each of its squares
MODELS.push('boneyard', 'skull-servant', 'prismatic-mist');
// Bestial Forces creatures (creature-<kind>, clips.json "creature"; tools/blender/mythology_models.py, _bake.py, _rig.py)
// and the Mythology relics as dropped-item models (item-<card id>, as pieceModels.ts objectModelId names them)
MODELS.push(...(JSON.parse(readFileSync(join(REPO_ROOT, 'data/art/clips.json'), 'utf8')).creature.kinds as string[]).map((k) => `creature-${k}`));
for (const c of JSON.parse(readFileSync(join(REPO_ROOT, 'data/cards/expansions/mythology.json'), 'utf8')) as { id: string; type: string }[]) {
  if (c.type === 'item') MODELS.push(`item-${c.id}`);
}
// Classic Grimoire (wiz-war-420k.11, tools/blender/gr_bake.py): its items as dropped-item models (item-<card id>) and
// the Wall of Shadow's veil on a border line
for (const c of JSON.parse(readFileSync(join(REPO_ROOT, 'data/cards/expansions/grimoire.json'), 'utf8')) as { id: string; type: string }[]) {
  if (c.type === 'item') MODELS.push(`item-${c.id}`);
}
MODELS.push('edge-shadow');
// the Totem spirits (wiz-war-pjh.1.23, tools/blender/bf_rig.py): board objects named by their engine kind, with an idle loop
MODELS.push(...['bear', 'cat', 'owl', 'raven', 'serpent', 'wolf'].map((a) => `spirit-of-the-${a}`));
for (const m of [...new Set(MODELS)]) add({ id: m, kind: 'model', image: null, model: null, source: 'procedural', status: 'placeholder', approval: null });

// Special effects assets (specs/003-special-effects, docs/3d-style-guide.md "Effects"): painted flipbook sheets
// (`image`, .webp in assets/fx) and small effect meshes (`model`, .glb in assets/fx). Made by tools/blender/fx_*.py.
// The client draws its procedural effects until an entry points at an approved file.
export const FX = [
  'fx-fire-burst',
  'fx-smoke-puff',
  'fx-fireball',
  'fx-splash',
  'fx-water-stream',
  'fx-flask',
  'fx-lightning',
  'fx-shockwave',
  'fx-fire-dart',
  'fx-runes',
  'fx-hex',
  'fx-shatter',
  'fx-shard',
  'fx-vortex',
  'fx-fog',
  'fx-wave',
  'fx-rocks',
  'fx-coin',
  'fx-feather',
  'fx-link',
  'fx-ghost',
  'fx-vines',
  'fx-gravity',
  'fx-glue',
  'fx-wind',
  'fx-door',
  'fx-pain-orb',
  'fx-mallet',
  'fx-fly',
  'fx-slash',
  'fx-foam',
];
for (const f of FX) add({ id: f, kind: 'fx', image: null, model: null, source: 'procedural', status: 'placeholder', approval: null });

// Card illustrations (wiz-war-830.7.4): one painting per unique card face, keyed by the card's `illustration`
// (cards in several schools share one; energy cards one per value). Imported by tools/import-illustrations.mjs.
const illustrations = JSON.parse(readFileSync(join(REPO_ROOT, 'data/art/card-illustrations.json'), 'utf8')).illustrations as Record<string, unknown>;
export const illustrationSlug = (key: string) =>
  key
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
for (const key of Object.keys(illustrations)) add({ id: illustrationSlug(key), kind: 'illustration', image: null, source: 'procedural', status: 'placeholder', approval: null });

// Painted UI kit (specs/007-ui-redesign/painted-3/KIT.md, wiz-war-830.7.5.2): 9-slice frames, buttons, ornaments
// and backgrounds in assets/ui (1x name.webp, 2x name@2x.webp; tools/import-ui-kit.py). One button base (btn): its
// states are CSS filters; frame-glass is the translucent frame for panels floating over the board. The title logo is its own
// layer (wiz-war-830.7.5.9): until ui:title has an image the client shows the name in the display face.
export const UI = ['frame', 'frame-glass', 'frame-top', 'btn', 'tab', 'tab-glass', 'portrait-ring', 'corner', 'clasp', 'gem-pull', 'btn-cap', 'bg-menu', 'bg-game', 'scene'];
for (const u of UI) add({ id: u, kind: 'ui', image: `assets/ui/${u}.webp`, source: 'original', status: 'in-review', approval: null });
// the tutors' still portraits for low-tier devices (the menu tour, wiz-war-hmf): renders of the approved guide models
for (const g of ['guide', 'guide-moon']) add({ id: `tutor-${g}`, kind: 'ui', image: `assets/ui/tutor-${g}.webp`, source: 'original', status: 'in-review', approval: null });
// The painted title (specs/007-ui-redesign/title): one 2x WebP, 960 px wide, shown at up to 480 CSS px.
if (existsSync(join(REPO_ROOT, 'assets/ui/title.webp'))) {
  const t = keep.get('ui:title');
  fresh.push(t?.image ? t : { id: 'title', kind: 'ui', image: 'assets/ui/title.webp', source: 'original', status: 'in-review', approval: null });
} else add({ id: 'title', kind: 'ui', image: null, source: 'procedural', status: 'placeholder', approval: null });
// The big die's painted 2D look (wiz-war-v0yq): drawn by the client (DiceRoll.tsx PaintedDie), approved as art
add({ id: 'die-2d', kind: 'ui', image: null, source: 'original', status: 'in-review', approval: null });
// The painted form controls' marks (wiz-war-ntvt, ui/controls.css): one-colour SVG masks tinted by the tokens; the
// chips, slider and toggle are CSS on the kit's colours and are reviewed with them (ctl-chip, ctl-slider)
for (const [id, file] of [
  ['ctl-check', 'check'],
  ['ctl-gem', 'gem'],
  ['ctl-chevron', 'chevron-emerald'],
  ['ctl-minus', 'minus'],
])
  add({ id, kind: 'ui', image: `assets/ui/controls/${file}.svg`, source: 'original', status: 'in-review', approval: null });
add({ id: 'ctl-slider', kind: 'ui', image: null, source: 'original', status: 'in-review', approval: null });
// the in-game top-bar chips and their panels' buttons, Owyn's option A (wiz-war-x5yz; replaced the emerald ctl-chip)
for (const [id, file] of [
  ['ctl-chip-tab', 'chip-tab'],
  ['ctl-menu-tab', 'menu-tab'],
  ['ctl-menu-tab-rtl', 'menu-tab-rtl'],
])
  add({ id, kind: 'ui', image: `assets/ui/controls/${file}.svg`, source: 'original', status: 'in-review', approval: null });
// Link-preview image and site icons (wiz-war-op7): served from the client build, made by tools/make-share-art.mjs
if (existsSync(join(REPO_ROOT, 'packages/client/public/og-image.jpg')))
  add({ id: 'share-image', kind: 'ui', image: 'packages/client/public/og-image.jpg', source: 'original', status: 'in-review', approval: null });

// audio (wiz-war-nzy.1): one entry per sprite sheet and music track in data/audio/sounds.json; the file is the
// preferred (Opus) one when present. A sheet flagged `placeholder` would be a generated stand-in.
const sounds = JSON.parse(readFileSync(join(REPO_ROOT, 'data/audio/sounds.json'), 'utf8')) as {
  sheets: Record<string, AudioDef>;
  music: Record<string, AudioDef>;
  ambience?: Record<string, AudioDef>;
};
interface AudioDef {
  files: Record<string, string>;
  placeholder?: boolean;
  /** where the sounds came from and under which licence (written by tools/audio-process.mjs) */
  licence?: string;
}
const audioFile = (d: AudioDef) => d.files.webm ?? d.files.m4a ?? Object.values(d.files)[0] ?? null;
for (const [id, d] of [...Object.entries(sounds.sheets), ...Object.entries(sounds.music), ...Object.entries(sounds.ambience ?? {})])
  add({
    id,
    kind: 'audio',
    image: null,
    audio: audioFile(d),
    source: d.placeholder ? 'procedural' : 'original',
    licence: d.placeholder ? 'generated placeholder (CC0)' : (d.licence ?? 'unknown'),
    status: d.placeholder ? 'placeholder' : 'in-review',
    approval: null,
  });

// voiced tutorial lines (wiz-war-nzy.4): one entry per locale, guide and line in data/audio/voice-lines.json
const voiceFile = join(REPO_ROOT, 'data/audio/voice-lines.json');
if (existsSync(voiceFile)) {
  const voice = JSON.parse(readFileSync(voiceFile, 'utf8')) as {
    guides: Record<string, { licence: string; source: string }>;
    lines: Record<string, Record<string, Record<string, { files: Record<string, string> }>>>;
  };
  for (const [locale, guides] of Object.entries(voice.lines))
    for (const [guide, lines] of Object.entries(guides))
      for (const [key, l] of Object.entries(lines))
        add({
          id: `voice-${locale}-${guide}-${key}`,
          kind: 'audio',
          image: null,
          audio: audioFile(l),
          source: 'original',
          licence: voice.guides[guide]?.licence ?? 'unknown',
          status: 'in-review',
          approval: null,
        });
}

// voice lines waiting for approval (data/audio/voice-pending.json, voice-gen stage): in review, not yet in the game
const pendingFile = join(REPO_ROOT, 'data/audio/voice-pending.json');
if (existsSync(pendingFile)) {
  const pending = JSON.parse(readFileSync(pendingFile, 'utf8')) as { lines: Record<string, Record<string, Record<string, { audio: string; licence: string }>>> };
  for (const [locale, guides] of Object.entries(pending.lines))
    for (const [guide, lines] of Object.entries(guides))
      for (const [key, l] of Object.entries(lines))
        add({ id: `voice-${locale}-${guide}-${key}`, kind: 'audio', image: null, audio: l.audio, source: 'original', licence: l.licence, status: 'in-review', approval: null });
}

// content hashes: the client adds ?v=<rev> to art URLs, so an updated file is never served stale from a cache
for (const e of fresh) {
  const path = e.model ?? e.audio ?? e.image;
  const abs = path ? join(REPO_ROOT, path) : null;
  if (abs && existsSync(abs)) e.rev = artRev(abs);
  else delete e.rev;
}

// wiz-war-czh.13: an entry whose card, sector or file went away is dropped only with --allow-delete
try {
  guardDeletions('art:manifest: dropping manifest entries', droppedEntries(existing, fresh));
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
const out = JSON.stringify({ version: 1, entries: fresh }, null, 2) + '\n';
if (process.argv.includes('--check')) {
  const same = existsSync(file) && readFileSync(file, 'utf8') === out;
  console.log(same ? 'art:manifest: up to date' : 'art:manifest: data/art/manifest.json is out of date (npm run art:manifest)');
  process.exit(same ? 0 : 1);
}
mkdirSync(join(REPO_ROOT, 'data/art'), { recursive: true });
writeFileSync(file, out);
const counts = fresh.reduce<Record<string, number>>((m, e) => ((m[e.kind] = (m[e.kind] ?? 0) + 1), m), {});
console.log(`Wrote ${fresh.length} entries to data/art/manifest.json`, counts);

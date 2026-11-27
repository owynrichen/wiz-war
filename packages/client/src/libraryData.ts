// Library catalogue (wiz-war-3e3.10): every card, wizard and form, token and object, board piece, table
// piece and spell effect, with its art status and backing data. Pure data, so tests can check that
// nothing in the game or the art manifest is missing from it.
import { ALL_CARDS, ART_MANIFEST, artFor, artReleaseProblems, IMPLS, implKey, SECTORS, sourceArt, type ArtEntry } from '@wizwar/engine';
import { CLIPS } from './animation';

export type LibSection = 'cards' | 'wizards' | 'objects' | 'boards' | 'table' | 'effects';

export const SECTIONS: { id: LibSection; title: string }[] = [
  { id: 'cards', title: 'Cards' },
  { id: 'wizards', title: 'Wizards & forms' },
  { id: 'objects', title: 'Tokens & objects' },
  { id: 'boards', title: 'Board' },
  { id: 'table', title: 'Table & pieces' },
  { id: 'effects', title: 'Spell effects' },
];

/** How an entry is previewed. 3D previews name a piece the preview renderer knows. */
export type Preview =
  | { type: 'image'; src: string }
  | { type: 'piece'; piece: string; model?: string; clips?: boolean }
  | { type: 'effect'; effect: string }
  | { type: 'layout'; players: 3 | 4 };

export interface LibEntry {
  section: LibSection;
  id: string;
  name: string;
  /** sub-heading within the section (school, kind...) */
  group: string;
  /** one or two lines shown in the detail view */
  summary: string;
  preview: Preview;
  /** art manifest entries this entry shows (a card's image, a piece's model...) */
  art: ArtEntry[];
  /** the backing game data, shown as JSON */
  data: unknown;
  /** links to other entries (section/id) */
  related: { section: LibSection; id: string; label: string }[];
}

const SCHOOL = /^(cantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy)-/;
const slug = (id: string) => id.replace(SCHOOL, '');
const model = (id: string) => artFor('model', id);
/** An entry's art: tokens drawn from a model count as that model (listed once). */
const arts = (xs: (ArtEntry | undefined)[]): ArtEntry[] => [...new Map(xs.filter((x): x is ArtEntry => !!x).map((a) => sourceArt(a)).map((a) => [`${a.kind}:${a.id}`, a])).values()];
const title = (s: string) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Spell effects with a dedicated visual, by card name (without school). */
export const EFFECTS: { id: string; name: string; cards: string[]; summary: string }[] = [
  { id: 'fireball', name: 'Fireball', cards: ['fireball'], summary: 'An arcing ball of fire that bursts on impact.' },
  { id: 'waterbolt', name: 'Waterbolt', cards: ['waterbolt'], summary: 'A bolt of water that arcs to its target.' },
  { id: 'fire-darts', name: 'Fire Darts', cards: ['fire-darts'], summary: 'Three darts of flame.' },
  { id: 'lightning-bolt', name: 'Lightning Bolt', cards: ['lightning-bolt'], summary: 'A flickering, jagged bolt.' },
  { id: 'psychic-storm', name: 'Psychic Storm', cards: ['psychic-storm'], summary: 'A wide purple shockwave.' },
  { id: 'erupt-earth', name: 'Rising walls', cards: ['wall-of-earth', 'create-wall'], summary: 'Rocks and dust erupt where a wall rises.' },
  { id: 'erupt-debris', name: 'Smashed walls', cards: ['destroy-wall', 'wallivore'], summary: 'Debris flies when a wall is destroyed.' },
  { id: 'wall-of-fire', name: 'Wall of Fire', cards: ['wall-of-fire'], summary: 'Flickering flame sheets along a border.' },
  { id: 'dust-cloud', name: 'Dust Cloud', cards: ['dust-cloud'], summary: 'Churning puffs of grit filling a square.' },
  { id: 'fog', name: 'Fog', cards: ['fog'], summary: 'Mist banks drifting across the board.' },
  { id: 'flood', name: 'Flood', cards: ['flood'], summary: 'Water rising over the board.' },
  { id: 'school-ring', name: 'Other spells', cards: [], summary: 'A ring in the school’s colour at the target.' },
  { id: 'damage', name: 'Damage number', cards: [], summary: 'Floating red damage.' },
  { id: 'death', name: 'Death', cards: [], summary: 'A red pillar where a wizard falls.' },
];

/** The effects assets (flipbooks, meshes) each effect is made of (specs/003-special-effects). */
const EFFECT_ART: Record<string, string[]> = { fireball: ['fx-fire-burst', 'fx-smoke-puff', 'fx-fireball'] };

const FORMS = ['big-man', 'golem', 'werewolf', 'slime', 'gnome', 'mist'];
const FORM_CARDS: Record<string, string> = { 'big-man': 'big-man-form', golem: 'golem-form', werewolf: 'werewolf-form', slime: 'slime-form', gnome: 'gnome-form', mist: 'mist-body' };

const OBJECTS: { id: string; name: string; summary: string; cards: string[]; token?: string }[] = [
  { id: 'treasure', name: 'Treasure', summary: 'A chest in its owner’s colour and style (banded, gilded, runic, strongbox or hoard), 0.45 of a square. Dropped, it falls and bounces; picked up, it lifts onto the carrier’s back.', cards: [], token: 'treasure' },
  { id: 'trap', name: 'Trap token (face down)', summary: 'All anyone else sees of a trap: real and blank tokens look the same.', cards: ['booby-trap'], token: 'trap' },
  { id: 'trap-booby-trap', name: 'Booby Trap', summary: 'A ring of spikes. Only its owner sees it, ghosted, until it is sprung.', cards: ['booby-trap'] },
  { id: 'rosebush', name: 'Rosebush', summary: 'Blocks line of sight; 3 physical damage to anyone who enters; 1 crack destroys it.', cards: ['rosebush'], token: 'rosebush' },
  { id: 'thornbush', name: 'Thornbush', summary: 'Blocks line of sight and catches anyone who enters.', cards: ['thornbush'], token: 'thornbush' },
  { id: 'stone-block', name: 'Stone Block', summary: 'Fills a square like a wall.', cards: ['stone-block'], token: 'stone-block' },
  { id: 'tacks', name: 'Tacks', summary: 'Damages wizards who step on them; can be gathered up.', cards: ['handful-of-tacks'], token: 'tacks' },
  { id: 'dust-cloud', name: 'Dust Cloud', summary: 'Blocks line of sight.', cards: ['dust-cloud'], token: 'dust-cloud' },
  { id: 'dropped-item', name: 'Dropped item (generic)', summary: 'Fallback for an item without its own model.', cards: [], token: 'dropped-item' },
];

const BOARD_PIECES: { id: string; name: string; summary: string; token?: string }[] = [
  { id: 'wall', name: 'Printed wall', summary: 'Fitted stone; each face is uplit by the glow of the sector it faces. Instanced.' },
  { id: 'wall-cracked', name: 'Printed wall, cracked', summary: 'A printed wall with 1–2 of its 5 cracks: shifted and chipped blocks, a little rubble.' },
  { id: 'wall-broken', name: 'Printed wall, broken', summary: 'A printed wall with 3–4 cracks: missing top stones and a rubble pile. One more and it falls.' },
  { id: 'created-wall', name: 'Created wall', summary: 'Translucent crystal in the caster colour, glowing runes inside; crystals shear and snap as it takes cracks.', token: 'created-wall' },
  { id: 'column', name: 'Column', summary: 'Carved pillar at wall ends. Instanced.' },
  { id: 'door', name: 'Door', summary: 'Banded oak; swings open when held; chained and warded when sealed.', token: 'sealed-door' },
  { id: 'portal', name: 'Portal', summary: 'Stone arch with swirling energy (3-player layout).' },
  { id: 'rubble', name: 'Rubble', summary: 'What is left of a destroyed wall.', token: 'destroyed-wall' },
];

const TABLE_PIECES: { id: string; name: string; summary: string; model?: string; token?: string }[] = [
  { id: 'table', name: 'Table', summary: 'Oak planks under warm lamp light.', model: 'table' },
  { id: 'die', name: 'Die (d4)', summary: 'Thrown beside the roller for every die roll.', model: 'die' },
  { id: 'life-dial', name: 'Life dial', summary: 'One per player; the pointer turns with life.', model: 'life-dial' },
  { id: 'card-back', name: 'Card back', summary: 'Hidden cards.', token: 'card-back' },
  { id: 'energy-token', name: 'Energy token', summary: 'Energy marker.', token: 'energy-token' },
  { id: 'crack', name: 'Crack marker', summary: 'Cracks on walls and doors.', token: 'crack' },
  { id: 'stun', name: 'Stun marker', summary: 'Stars over a stunned wizard.', token: 'stun' },
  { id: 'wall-of-fire', name: 'Wall of Fire', summary: 'Flame overlay on a border.', token: 'wall-of-fire' },
];

function effectForCard(cardId: string): string | undefined {
  const s = slug(cardId);
  return EFFECTS.find((e) => e.cards.includes(s))?.id;
}

let cache: LibEntry[] | null = null;

/** Every library entry, in display order. */
export function libraryEntries(): LibEntry[] {
  if (cache) return cache;
  const out: LibEntry[] = [];
  for (const c of ALL_CARDS) {
    const s = slug(c.id);
    const related: LibEntry['related'] = [];
    if (c.type === 'item') related.push({ section: 'objects', id: `item-${s}`, label: 'Dropped item model' });
    const obj = OBJECTS.find((o) => o.cards.includes(s));
    if (obj) related.push({ section: 'objects', id: obj.id, label: obj.name });
    if (s === 'booby-trap') related.push({ section: 'objects', id: 'trap-booby-trap', label: 'Trap model' });
    const fx = effectForCard(c.id);
    if (fx) related.push({ section: 'effects', id: fx, label: 'Spell effect' });
    const form = Object.entries(FORM_CARDS).find(([, card]) => card === s)?.[0];
    if (form) related.push({ section: 'wizards', id: `form-${form}`, label: 'Form model' });
    const art = artFor('card', c.id);
    out.push({
      section: 'cards',
      id: c.id,
      name: c.name,
      group: c.school,
      summary: c.text || `${c.type} card`,
      preview: { type: 'image', src: `/${art?.image ?? c.images[0]}` },
      art: arts([art, artFor('illustration', c.illustration.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, ''))]),
      data: { ...c, implemented: !!IMPLS[implKey(c.id)] },
      related,
    });
  }
  out.push({
    section: 'wizards',
    id: 'wizard',
    name: 'Wizard',
    group: 'Wizard',
    summary: `Tabletop miniature in the player’s colour. ${CLIPS.length} animation states.`,
    preview: { type: 'piece', piece: 'wizard', model: 'wizard', clips: true },
    art: arts([model('wizard'), artFor('token', 'wizard')]),
    data: { clips: CLIPS },
    related: [],
  });
  for (const f of FORMS) {
    const card = ALL_CARDS.find((c) => slug(c.id) === FORM_CARDS[f]);
    out.push({
      section: 'wizards',
      id: `form-${f}`,
      name: card?.name ?? title(f),
      group: 'Transformed forms',
      summary: card?.text ?? '',
      preview: { type: 'piece', piece: `form-${f}`, model: `form-${f}`, clips: true },
      art: arts([model(`form-${f}`), artFor('token', `form-${f}`)]),
      data: { clips: CLIPS, card: card?.id },
      related: card ? [{ section: 'cards', id: card.id, label: card.name }] : [],
    });
  }
  for (const o of OBJECTS)
    out.push({
      section: 'objects',
      id: o.id,
      name: o.name,
      group: o.id.startsWith('trap') ? 'Traps' : o.id === 'treasure' ? 'Treasure' : 'Created objects',
      summary: o.summary,
      preview: { type: 'piece', piece: o.id, model: o.id },
      art: arts([model(o.id), o.token ? artFor('token', o.token) : undefined]),
      data: { kind: o.id },
      related: o.cards.flatMap((s) => ALL_CARDS.filter((c) => slug(c.id) === s).map((c) => ({ section: 'cards' as const, id: c.id, label: c.name }))),
    });
  for (const c of ALL_CARDS.filter((x) => x.type === 'item')) {
    const id = `item-${slug(c.id)}`;
    out.push({
      section: 'objects',
      id,
      name: c.name,
      group: 'Dropped items',
      summary: `${c.name}, dropped on the board.`,
      preview: { type: 'piece', piece: 'dropped-item', model: id },
      art: arts([model(id)]),
      data: { card: c.id, traits: c.traits },
      related: [{ section: 'cards', id: c.id, label: c.name }],
    });
  }
  for (const s of SECTORS) {
    const art = artFor('board', s.id);
    out.push({
      section: 'boards',
      id: s.id,
      name: `${title(s.color)} sector, side ${s.side}`,
      group: 'Sector tiles',
      summary: `Home ${s.home[0]},${s.home[1]} · ${s.hWalls.length + s.vWalls.length} wall segments · ${s.treasureStarts.length} treasure starts`,
      preview: { type: 'image', src: `/${art?.image ?? s.image}` },
      art: arts([art]),
      data: s,
      related: [],
    });
  }
  for (const n of [3, 4] as const)
    out.push({
      section: 'boards',
      id: `layout-${n}`,
      name: `${n}-player layout`,
      group: 'Layouts',
      summary: n === 3 ? 'Three sectors plus portals linking the open edges.' : 'Four sectors in a square.',
      preview: { type: 'layout', players: n },
      art: [],
      data: { players: n },
      related: [],
    });
  for (const p of BOARD_PIECES)
    out.push({
      section: 'boards',
      id: p.id,
      name: p.name,
      group: '3D board pieces',
      summary: p.summary,
      preview: { type: 'piece', piece: p.id, model: p.id },
      art: arts([model(p.id), p.token ? artFor('token', p.token) : undefined]),
      data: { piece: p.id },
      related: [],
    });
  for (const p of TABLE_PIECES)
    out.push({
      section: 'table',
      id: p.id,
      name: p.name,
      group: p.model ? 'Table' : 'Tokens',
      summary: p.summary,
      preview: p.model ? { type: 'piece', piece: p.id, model: p.model } : { type: 'piece', piece: p.id },
      art: arts([p.model ? model(p.model) : undefined, p.token ? artFor('token', p.token) : undefined]),
      data: { piece: p.id },
      related: [],
    });
  for (const e of EFFECTS)
    out.push({
      section: 'effects',
      id: e.id,
      name: e.name,
      group: 'Spell effects',
      summary: e.summary,
      preview: { type: 'effect', effect: e.id },
      art: arts((EFFECT_ART[e.id] ?? []).map((id) => artFor('fx', id))),
      data: { cards: e.cards },
      related: e.cards.flatMap((s) => ALL_CARDS.filter((c) => slug(c.id) === s).map((c) => ({ section: 'cards' as const, id: c.id, label: c.name }))),
    });
  cache = out;
  return out;
}

export type ArtFilter = 'all' | 'needs-art' | 'in-review' | 'approved';

/** Where an entry's art stands, for filters and badges. */
export function artStatus(e: LibEntry): Exclude<ArtFilter, 'all'> | 'none' {
  if (!e.art.length) return 'none';
  if (e.art.every((a) => a.status === 'approved' && !artReleaseProblems({ version: 1, entries: [a] }).length)) return 'approved';
  if (e.art.some((a) => a.status === 'in-review')) return 'in-review';
  return 'needs-art';
}

export function matches(e: LibEntry, query: string, filter: ArtFilter): boolean {
  if (filter !== 'all' && artStatus(e) !== filter) return false;
  const q = query.trim().toLowerCase();
  return !q || `${e.name} ${e.group} ${e.summary} ${e.id}`.toLowerCase().includes(q);
}

/** Overall art progress across the whole manifest. */
export function artProgress() {
  // tokens drawn from a model aren't separate art; their models are counted
  const all = ART_MANIFEST.entries.filter((a) => !(a.kind === 'token' && a.from));
  const problems = new Set(artReleaseProblems().map((p) => p.split(' ')[0]));
  return {
    total: all.length,
    approved: all.filter((a) => !problems.has(`${a.kind}:${a.id}`)).length,
    inReview: all.filter((a) => a.status === 'in-review').length,
    standIns: all.filter((a) => (a.kind === 'model' && !a.model) || a.source === 'procedural').length,
    scans: all.filter((a) => a.source === 'scan').length,
  };
}

export function findEntry(section: string, id: string): LibEntry | undefined {
  return libraryEntries().find((e) => e.section === section && e.id === id);
}

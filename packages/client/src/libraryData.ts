// Library catalogue (wiz-war-3e3.10): every card, wizard and form, token and object, board piece, table
// piece and spell effect, with its art status and backing data. Pure data, so tests can check that
// nothing in the game or the art manifest is missing from it.
import ninthDeck from '../../../data/cards/decks/ninth-edition.json';
import { ALL_CARDS, playableCards, artReleaseProblems, IMPLS, implKey, SECTORS, type ArtEntry } from '@wizwar/engine';
import { artFor, LIBRARY_ART as ART_MANIFEST, sourceArt } from './artLibrary';
import { ARTIFACT_MODEL, ARTIFACTS } from './artifactKit';
import { CLIPS } from './animation';
import { GUIDE_CLIPS, VISEMES } from './guide';
import { PROJECTILE_ART } from './fxArt';
import { LIBRARY_ID, SPELL_EFFECTS } from './spellFxData';
import { ILLUSTRATIONS_BY_EFFECT } from './workshop/fxChoices';
import { SOUNDS, variantsOf } from './sfx';
import { MUSIC_TRACKS } from './music';
import { cardName, cardRulesText, label, lang, t } from './i18n';
import './libraryText';
import './rulesText';
import { voiceRows } from './voiceLibrary';
import LEFT_OUT from '../../../data/library/left-out.json';

export type LibSection = 'cards' | 'wizards' | 'objects' | 'boards' | 'table' | 'effects' | 'sounds' | 'music' | 'voice' | 'malefic-curses' | 'bestial-forces' | 'classic-grimoire' | 'left-out';

/** A card illustration's manifest id (its key, slugged as tools/art-manifest.ts does). */
const illustrationId = (key: string) =>
  key
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

export const SECTIONS: { id: LibSection; title: string }[] = [
  { id: 'cards', title: 'Cards' },
  { id: 'wizards', title: 'Wizards & forms' },
  { id: 'objects', title: 'Tokens & objects' },
  { id: 'boards', title: 'Board' },
  { id: 'table', title: 'Table & pieces' },
  { id: 'effects', title: 'Spell effects' },
  { id: 'sounds', title: 'Sounds' },
  { id: 'music', title: 'Music' },
  { id: 'voice', title: 'Tutorial voice' },
  // one section per playable expansion (wiz-war-pjh.3): its schools, cards, markers and rules notes
  { id: 'malefic-curses', title: 'Malefic Curses' },
  { id: 'bestial-forces', title: 'Bestial Forces' },
  { id: 'classic-grimoire', title: 'Classic Grimoire' },
  // 9th and 5th edition cards and rules we chose not to add, with why (wiz-war-420k.15, specs/018-ninth-edition-review)
  { id: 'left-out', title: 'Left out' },
];

/** How an entry is previewed. 3D previews name a piece the preview renderer knows. */
export type Preview =
  | { type: 'image'; src: string }
  /** a card, drawn by the game from its data (specs/004-card-system) */
  | { type: 'card'; defId: string }
  /** a painted 2D token, shown beside a slice of the board where it appears */
  | { type: 'token'; token: string; src: string }
  | { type: 'piece'; piece: string; model?: string; clips?: boolean }
  /** the tutorial guide wizard (GuideWizard): its clips and mouth shapes */
  | { type: 'guide'; model?: string }
  | { type: 'effect'; effect: string }
  | { type: 'layout'; players: 3 | 4 }
  /** sound effects: a play button for each variation (wiz-war-nzy.2) */
  | { type: 'sound'; ids: string[] }
  /** a music track with play/stop (and, for a gameplay loop, its tension layer) (wiz-war-nzy.3) */
  | { type: 'music'; id: string; layered: boolean }
  /** a spoken tutorial line: the guide saying it, its caption, waveform and spectrum (wiz-war-nzy.11) */
  | { type: 'voice'; key: string }
  /** an expansion's school or rule: its painted icon (if any) and a link to the rules section that explains it */
  | { type: 'note'; icon?: string; rules?: string; /** an approved card illustration shown with the note */ card?: string };

export interface LibEntry {
  section: LibSection;
  id: string;
  name: string;
  /** sub-heading within the section (school, kind...) */
  group: string;
  /** one or two lines shown in the detail view */
  summary: string;
  /** short extra lines under the summary (e.g. "In the 9th edition deck (×2)") */
  notes?: string[];
  preview: Preview;
  /** art manifest entries this entry shows (a card's image, a piece's model...) */
  art: ArtEntry[];
  /** the backing game data, shown as JSON */
  data: unknown;
  /** links to other entries (section/id) */
  related: { section: LibSection; id: string; label: string }[];
}

const SCHOOL = /^(cantrip|blackcantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy|hexcraft|chaos|necromancy)-/;
const slug = (id: string) => id.replace(SCHOOL, '');
const model = (id: string) => artFor('model', id);
/** An entry's art: tokens drawn from a model count as that model (listed once). */
const arts = (xs: (ArtEntry | undefined)[]): ArtEntry[] => [
  ...new Map(
    xs
      .filter((x): x is ArtEntry => !!x)
      .map((a) => sourceArt(a))
      .map((a) => [`${a.kind}:${a.id}`, a]),
  ).values(),
];
const title = (s: string) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const cardLink = (c: { id: string }) => ({ section: 'cards' as const, id: c.id, label: cardName(c.id) });

/** Spell effects with a dedicated visual, by card name (without school). */
export const EFFECTS: { id: string; cards: string[] }[] = [
  { id: 'fireball', cards: ['fireball'] },
  { id: 'waterbolt', cards: ['waterbolt'] },
  { id: 'fire-darts', cards: ['fire-darts'] },
  { id: 'drake-breath', cards: ['flame-breath'] },
  { id: 'lightning-bolt', cards: ['lightning-bolt'] },
  { id: 'zot', cards: ['zot'] },
  { id: 'mental-force', cards: ['mental-force'] },
  { id: 'acid-bath', cards: ['acid-bath'] },
  // casting, countering, area spells, clouds and auras, walls (wiz-war-txh.3-6)
  ...SPELL_EFFECTS.map((e) => ({ id: LIBRARY_ID[e.id] ?? e.id, cards: e.cards })),
  { id: 'damage', cards: [] },
  { id: 'death', cards: [] },
  { id: 'heal', cards: [] },
  { id: 'stun', cards: [] },
  { id: 'deflect', cards: [] },
  { id: 'teleport', cards: ['teleport'] },
  { id: 'transform', cards: [] },
  { id: 'item-use', cards: [] },
  { id: 'throw', cards: [] },
  { id: 'trap-sprung', cards: ['booby-trap'] },
];

/** The effects assets (flipbooks, meshes) each effect is made of (specs/003-special-effects). */
const EFFECT_ART: Record<string, string[]> = {
  fireball: ['fx-fire-burst', 'fx-smoke-puff', 'fx-fireball'],
  ...PROJECTILE_ART,
  // spell effects that borrow an approved flipbook (they play without it, just plainer)
  'psychic-storm': ['fx-vortex', 'fx-lightning'],
  cast: ['fx-runes'],
  mark: ['fx-runes'],
  ward: ['fx-runes'],
  dispel: ['fx-runes'],
  meditate: ['fx-runes'],
  add: ['fx-runes'],
  gravity: ['fx-gravity', 'fx-runes'],
  'slow-death': ['fx-runes'],
  'seal-door': ['fx-runes'],
  'trap-set': ['fx-runes'],
  shield: ['fx-hex', 'fx-runes'],
  'full-shield': ['fx-hex'],
  negate: ['fx-shatter', 'fx-shard'],
  'anti-anti': ['fx-shatter', 'fx-shard'],
  shatter: ['fx-shatter', 'fx-shard'],
  'fools-gold': ['fx-coin'],
  featherweight: ['fx-feather'],
  'pain-link': ['fx-link'],
  astral: ['fx-ghost'],
  vines: ['fx-vines'],
  thorns: ['fx-vines'],
  windrider: ['fx-wind'],
  'mad-dash': ['fx-wind'],
  'create-door': ['fx-door'],
  'ka-bong': ['fx-mallet', 'fx-shockwave'],
  backlash: ['fx-water-stream', 'fx-runes', 'fx-shockwave'],
  boost: ['fx-shockwave'],
  'rotate-sector': ['fx-smoke-puff'],
  'stone-spikes': ['fx-rocks', 'fx-smoke-puff'],
  invisible: ['fx-shockwave'],
  'pick-lock': ['fx-runes'],
  'pass-wall': ['fx-shockwave'],
  'stone-block': ['fx-rocks', 'fx-smoke-puff'],
  powerthrust: ['fx-shockwave', 'fx-smoke-puff'],
  'brain-burn': ['fx-fire-burst', 'fx-smoke-puff'],
  yoink: ['fx-shockwave'],
  'thought-steal': ['fx-water-stream', 'fx-smoke-puff'],
  swap: ['fx-runes', 'fx-water-stream', 'fx-smoke-puff'],
  'heave-ho': ['fx-smoke-puff'],
  'drop-object': ['fx-shockwave'],
  'stone-dead': ['fx-rocks', 'fx-runes', 'fx-smoke-puff'],
  homunculus: ['fx-flask', 'fx-ghost', 'fx-smoke-puff'],
  'around-the-corner': ['fx-water-stream', 'fx-runes'],
  'rock-throw': ['fx-rocks', 'fx-smoke-puff'],
  boomstone: ['fx-rocks', 'fx-fire-burst', 'fx-smoke-puff'],
  tacks: ['fx-shard'],
  bloodshard: ['fx-shard', 'fx-water-stream', 'fx-shatter'],
  'gem-pulse': ['fx-shockwave'],
  'null-powder': ['fx-smoke-puff'],
  // the feedback bursts (FeedbackFx.tsx BURST_ART)
  damage: ['fx-shockwave'],
  death: ['fx-smoke-puff'],
  heal: ['fx-shockwave'],
  stun: ['fx-shockwave'],
  deflect: ['fx-hex', 'fx-shockwave'],
  teleport: ['fx-shockwave'],
  transform: ['fx-smoke-puff'],
  'item-use': ['fx-shockwave'],
  throw: ['fx-shockwave'],
  'trap-sprung': ['fx-shockwave', 'fx-smoke-puff'],
  'globe-of-pain': ['fx-pain-orb', ...PROJECTILE_ART['globe-of-pain']],
  wizardblade: ['fx-slash'],
  disease: ['fx-fly', 'fx-smoke-puff'],
  'dust-cloud': ['fx-smoke-puff'],
  fog: ['fx-fog', 'fx-smoke-puff'],
  flood: ['fx-wave', 'fx-foam', 'fx-splash'],
  'mist-body': ['fx-smoke-puff'],
  'fire-cloak': ['fx-fire-burst'],
  'wall-of-fire': ['fx-fire-burst'],
  'erupt-earth': ['fx-rocks', 'fx-smoke-puff'],
  'erupt-debris': ['fx-rocks', 'fx-smoke-puff'],
  glue: ['fx-glue', 'fx-splash'],
  solvent: ['fx-glue', 'fx-smoke-puff'],
  'share-life': ['fx-water-stream', 'fx-shockwave'],
  absorb: ['fx-water-stream', 'fx-shockwave', 'fx-lightning'],
};

const FORMS = ['big-man', 'golem', 'werewolf', 'slime', 'gnome', 'mist'];
const FORM_CARDS: Record<string, string> = { 'big-man': 'big-man-form', golem: 'golem-form', werewolf: 'werewolf-form', slime: 'slime-form', gnome: 'gnome-form', mist: 'mist-body' };

const OBJECTS: { id: string; cards: string[]; token?: string }[] = [
  { id: 'treasure', cards: [], token: 'treasure' },
  { id: 'trap', cards: ['booby-trap'], token: 'trap' },
  { id: 'trap-booby-trap', cards: ['booby-trap'] },
  { id: 'rosebush', cards: ['rosebush'], token: 'rosebush' },
  { id: 'thornbush', cards: ['thornbush'], token: 'thornbush' },
  { id: 'stone-block', cards: ['stone-block'], token: 'stone-block' },
  { id: 'tacks', cards: ['handful-of-tacks'], token: 'tacks' },
  { id: 'dust-cloud', cards: ['dust-cloud'], token: 'dust-cloud' },
  { id: 'dropped-item', cards: [], token: 'dropped-item' },
  // hex markers (Malefic Curses): one model per hex card, named by the engine's hex key
  ...['amnesia', 'lethargy', 'pain', 'teleportation'].map((h) => ({ id: `hex-of-${h}`, cards: [`hexcraft-hex-of-${h}`] })),
];

const BOARD_PIECES: { id: string; token?: string }[] = [
  // each printed wall stage and the column come in three looks, picked per position (wiz-war-8ew.30)
  ...['wall', 'wall-cracked', 'wall-broken'].flatMap((w) => [{ id: w }, { id: `${w}-b` }, { id: `${w}-c` }]),
  { id: 'created-wall', token: 'created-wall' },
  { id: 'column' },
  { id: 'column-b' },
  { id: 'column-c' },
  { id: 'door', token: 'sealed-door' },
  { id: 'portal' },
  { id: 'rubble', token: 'destroyed-wall' },
];

const TABLE_PIECES: { id: string; model?: string; token?: string }[] = [
  { id: 'table', model: 'table' },
  { id: 'die', model: 'die' },
  { id: 'life-dial', model: 'life-dial' },
  { id: 'prop-candle', model: 'prop-candle' },
  { id: 'prop-coins', model: 'prop-coins' },
  { id: 'prop-book', model: 'prop-book' },
  { id: 'prop-gems', model: 'prop-gems' },
  { id: 'prop-teacup', model: 'prop-teacup' },
  { id: 'prop-dice-tray', model: 'prop-dice-tray' },
  { id: 'prop-scroll', model: 'prop-scroll' },
  { id: 'prop-marker', model: 'prop-marker' },
  ...ARTIFACTS.map((a) => ({ id: `artifact-${a}`, model: ARTIFACT_MODEL })),
  { id: 'card-back', token: 'card-back' },
  { id: 'energy-token', token: 'energy-token' },
  { id: 'crack', token: 'crack' },
  { id: 'stun', token: 'stun' },
  { id: 'wall-of-fire', token: 'wall-of-fire' },
];

function effectForCard(cardId: string): string | undefined {
  const s = slug(cardId);
  return EFFECTS.find((e) => e.cards.includes(s))?.id;
}

let cache: { lang: string; entries: LibEntry[] } | null = null;

/** Every library entry, in display order, with text in the active language. */
export function libraryEntries(): LibEntry[] {
  if (cache?.lang === lang()) return cache.entries;
  const out: LibEntry[] = [];
  // base cards and the playable expansion schools' cards (specs/013-malefic-curses)
  for (const c of playableCards()) {
    const s = slug(c.id);
    const related: LibEntry['related'] = [];
    if (c.type === 'item') related.push({ section: 'objects', id: `item-${s}`, label: t('library.related.droppedItem') });
    const obj = OBJECTS.find((o) => o.cards.includes(s));
    if (obj) related.push({ section: 'objects', id: obj.id, label: t(`library.entry.object.${obj.id}`) });
    if (s === 'booby-trap') related.push({ section: 'objects', id: 'trap-booby-trap', label: t('library.related.trap') });
    const fx = effectForCard(c.id);
    if (fx) related.push({ section: 'effects', id: fx, label: t('library.related.effect') });
    const form = Object.entries(FORM_CARDS).find(([, card]) => card === s)?.[0];
    if (form) related.push({ section: 'wizards', id: `form-${form}`, label: t('library.related.form') });
    const art = artFor('card', c.id);
    out.push({
      section: 'cards',
      id: c.id,
      name: cardName(c.id),
      group: c.expansion ? t('library.group.expansionSchool', { school: t(`school.${c.school}`), expansion: t(`expansion.${c.expansion}`) }) : t(`school.${c.school}`),
      // inline icons ({icon:los}) read as their range name in the plain-text summary
      summary: cardRulesText(c.id).replace(/\{icon:(\w+)\}/g, (_, k: string) => label('range', k).toLowerCase()) || t(`library.summary.card.${c.type}`),
      ...(NINTH_COPIES.has(c.id) ? { notes: [t('library.ninthDeck.copies', { n: NINTH_COPIES.get(c.id)! })] } : {}),
      preview: { type: 'card', defId: c.id },
      art: arts([art, artFor('illustration', illustrationId(c.illustration))]),
      data: { ...c, implemented: !!IMPLS[implKey(c.id)] },
      related,
    });
  }
  out.push({
    section: 'wizards',
    id: 'wizard',
    name: t('library.entry.wizard'),
    group: t('library.group.wizard'),
    summary: t('library.summary.wizard', { n: CLIPS.length }),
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
      name: card ? cardName(card.id) : title(f),
      group: t('library.group.forms'),
      summary: card ? cardRulesText(card.id) : '',
      preview: { type: 'piece', piece: `form-${f}`, model: `form-${f}`, clips: true },
      art: arts([model(`form-${f}`), artFor('token', `form-${f}`)]),
      data: { clips: CLIPS, card: card?.id },
      related: card ? [cardLink(card)] : [],
    });
  }
  out.push({
    section: 'wizards',
    id: 'guide',
    name: t('library.entry.guide'),
    group: t('library.group.tutorial'),
    summary: t('library.summary.guide', { n: GUIDE_CLIPS.length }),
    preview: { type: 'guide' },
    art: arts([model('guide')]),
    data: { clips: GUIDE_CLIPS, visemes: VISEMES },
    related: [],
  });
  out.push({
    section: 'wizards',
    id: 'guide-moon',
    name: t('library.entry.guideMoon'),
    group: t('library.group.tutorial'),
    summary: t('library.summary.guideMoon', { n: GUIDE_CLIPS.length }),
    preview: { type: 'guide', model: 'guide-moon' },
    art: arts([model('guide-moon')]),
    data: { clips: GUIDE_CLIPS, visemes: VISEMES },
    related: [],
  });
  for (const o of OBJECTS)
    out.push({
      section: 'objects',
      id: o.id,
      name: t(`library.entry.object.${o.id}`),
      group: t(o.id.startsWith('trap') ? 'library.group.traps' : o.id.startsWith('hex-') ? 'library.group.hexes' : o.id === 'treasure' ? 'library.group.treasure' : 'library.group.createdObjects'),
      summary: t(`library.summary.object.${o.id}`),
      // an object drawn by an effect rather than a model (the dust cloud) shows its painted 2D token
      preview: !model(o.id) && o.token && artFor('token', o.token)?.image ? { type: 'token', token: o.token, src: `/${artFor('token', o.token)!.image}` } : { type: 'piece', piece: o.id, model: o.id },
      art: arts([model(o.id), o.token ? artFor('token', o.token) : undefined]),
      data: { kind: o.id },
      related: o.cards.flatMap((s) =>
        playableCards()
          .filter((c) => slug(c.id) === s)
          .map(cardLink),
      ),
    });
  // one entry per item model (Black Cantrip's Large Rock is White Cantrip's)
  for (const c of playableCards().filter((x, i, all) => x.type === 'item' && all.findIndex((y) => slug(y.id) === slug(x.id)) === i)) {
    const id = `item-${slug(c.id)}`;
    out.push({
      section: 'objects',
      id,
      name: cardName(c.id),
      group: t('library.group.droppedItems'),
      summary: t('library.summary.droppedItem', { name: cardName(c.id) }),
      preview: { type: 'piece', piece: 'dropped-item', model: id },
      art: arts([model(id)]),
      data: { card: c.id, traits: c.traits },
      related: [cardLink(c)],
    });
  }
  for (const s of SECTORS) {
    const art = artFor('board', s.id);
    out.push({
      section: 'boards',
      id: s.id,
      name: t('library.entry.sector', { color: t(`library.color.${s.color}`), side: s.side }),
      group: t('library.group.sectors'),
      summary: t('library.summary.sector', { x: s.home[0], y: s.home[1], walls: s.hWalls.length + s.vWalls.length, treasures: s.treasureStarts.length }),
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
      name: t('library.entry.layout', { n }),
      group: t('library.group.layouts'),
      summary: t(`library.summary.layout.${n}`),
      preview: { type: 'layout', players: n },
      art: [],
      data: { players: n },
      related: [],
    });
  for (const p of BOARD_PIECES)
    out.push({
      section: 'boards',
      id: p.id,
      name: t(`library.entry.board.${p.id}`),
      group: t('library.group.boardPieces'),
      summary: t(`library.summary.board.${p.id}`),
      preview: { type: 'piece', piece: p.id, model: p.id },
      art: arts([model(p.id), p.token ? artFor('token', p.token) : undefined]),
      data: { piece: p.id },
      related: [],
    });
  for (const p of TABLE_PIECES)
    out.push({
      section: 'table',
      id: p.id,
      name: t(`library.entry.table.${p.id}`),
      group: t(p.model === ARTIFACT_MODEL ? 'library.group.artifacts' : p.model ? 'library.group.table' : 'library.group.tokens'),
      summary: t(`library.summary.table.${p.id}`),
      // a painted 2D token shows its image; modelled pieces (and tokens not painted yet) their 3D preview
      preview: p.model
        ? { type: 'piece', piece: p.id, model: p.model }
        : p.token && artFor('token', p.token)?.image
          ? { type: 'token', token: p.token, src: `/${artFor('token', p.token)!.image}` }
          : { type: 'piece', piece: p.id },
      // the table lists its other woods too (Graphics setting options, wiz-war-8ew.46)
      art: arts([p.model ? model(p.model) : undefined, p.token ? artFor('token', p.token) : undefined, ...(p.id === 'table' ? [model('table-walnut'), model('table-inlay')] : [])]),
      data: { piece: p.id },
      related: [],
    });
  for (const e of EFFECTS)
    out.push({
      section: 'effects',
      id: e.id,
      name: t(`library.entry.effect.${e.id}`),
      group: t('library.group.effects'),
      summary: t(`library.summary.effect.${e.id}`),
      preview: { type: 'effect', effect: e.id },
      art: arts((EFFECT_ART[e.id] ?? []).map((id) => artFor('fx', id))),
      data: { cards: e.cards },
      related: e.cards.flatMap((s) => ALL_CARDS.filter((c) => slug(c.id) === s).map(cardLink)),
    });
  // the generic caster paintings player-made cards can use (wiz-war-1ve4.1): listed by effect in the Workshop, so
  // they sit with the spell effects (not in the Cards list, whose thumbnails the visual check waits on)
  for (const key of new Set(Object.values(ILLUSTRATIONS_BY_EFFECT).flat())) {
    const id = illustrationId(key);
    const art = artFor('illustration', id);
    if (!art?.image || ALL_CARDS.some((c) => c.illustration === key)) continue;
    out.push({
      section: 'effects',
      id: `workshop-art-${id}`,
      name: t(`library.workshopArt.${id}`),
      group: t('library.group.workshopArt'),
      summary: t('library.summary.workshopArt'),
      preview: { type: 'image', src: `/${art.image}` },
      art: arts([art]),
      data: { illustration: key },
      related: [],
    });
  }
  for (const snd of SOUNDS) {
    const ids = variantsOf(snd.id);
    out.push({
      section: 'sounds',
      id: snd.id,
      name: t(`library.sound.${snd.id}`),
      group: t(`library.soundGroup.${snd.group}`),
      summary: t('library.summary.sound', { n: ids.length }),
      preview: { type: 'sound', ids },
      art: arts([artFor('audio', snd.sheet)]),
      data: { sheet: snd.sheet, sprites: ids },
      related: [],
    });
  }
  for (const m of MUSIC_TRACKS) {
    const layered = m.group === 'gameplay' && !m.id.endsWith('-tension');
    out.push({
      section: 'music',
      id: m.id,
      name: t(`library.music.${m.id}`),
      group: t(`library.musicGroup.${m.group}`),
      summary: t(m.group === 'stingers' ? 'library.summary.musicStinger' : layered ? 'library.summary.musicLayered' : 'library.summary.music'),
      preview: { type: 'music', id: m.id, layered },
      art: arts([artFor('audio', m.id)]),
      data: { track: m.id },
      related: [],
    });
  }
  // tutorial voice lines: captions in the interface language; the section's own filters pick the locale and guide
  for (const r of voiceRows(lang()))
    out.push({
      section: 'voice',
      id: r.key,
      name: r.caption,
      group: `${t(r.tutorialTitle)} · ${t(r.lessonTitle)}`,
      summary: '',
      preview: { type: 'voice', key: r.key },
      art: ART_MANIFEST.entries.filter((a) => a.kind === 'audio' && a.id.startsWith('voice-') && a.id.endsWith(`-${r.key}`)),
      data: { key: r.key, tutorial: r.tutorial, lesson: r.lesson, params: r.params },
      related: [],
    });
  out.push(...maleficCursesEntries(out));
  out.push(...bestialForcesEntries(out));
  out.push(...grimoireEntries(out));
  out.push(...leftOutEntries());
  cache = { lang: lang(), entries: out };
  return out;
}

const MC_SCHOOLS = ['Hexcraft', 'Chaos', 'Necromancy'];
/** Markers the Malefic Curses spells leave on the board: hex runes (with models) and the Chaos and Necromancy creations. */
const MC_MARKERS: { id: string; card: string; object?: string }[] = [
  ...['amnesia', 'lethargy', 'pain', 'teleportation'].map((h) => ({ id: `hex-of-${h}`, card: `hexcraft-hex-of-${h}`, object: `hex-of-${h}` })),
  { id: 'prismatic-mist', card: 'chaos-prismatic-mist' },
  { id: 'boneyard', card: 'necromancy-boneyard' },
  { id: 'skull-servant', card: 'necromancy-skull-servant' },
];
/** Rules notes: each is a paragraph of the rules reference's Malefic Curses section (rules.maleficCurses.pN). */
const MC_NOTES: { id: string; p: number; card?: string; icon?: string }[] = [
  { id: 'hex-placing', p: 2, card: 'hexcraft-hex-of-pain' },
  { id: 'hex-triggering', p: 3, card: 'hexcraft-hex-of-lethargy' },
  { id: 'hex-removal', p: 4, card: 'cantrip-dispel' },
  { id: 'same-sector', p: 5, icon: 'range-sector' },
  { id: 'flash-energy', p: 6, card: 'hexcraft-flash-energy-6' },
  { id: 'random-energy', p: 7, card: 'chaos-random-energy-2' },
  { id: 'random-magic', p: 8, card: 'chaos-random-energy-3' },
  { id: 'teleporting', p: 9, card: 'hexcraft-hex-of-teleportation' },
  { id: 'teleport-edges', p: 10 },
  { id: 'several-targets', p: 11, icon: 'type-attack' },
];

/** The Malefic Curses section (wiz-war-pjh.3): schools, cards by school, board markers and rules notes. */
function maleficCursesEntries(base: LibEntry[]): LibEntry[] {
  const section: LibSection = 'malefic-curses';
  const cards = playableCards().filter((c) => c.expansion === 'malefic-curses');
  const out: LibEntry[] = [];
  for (const sc of MC_SCHOOLS) {
    const mine = cards.filter((c) => c.school === sc);
    if (!mine.length) continue;
    out.push({
      section,
      id: `school-${sc.toLowerCase()}`,
      name: t(`school.${sc}`),
      group: t('library.mc.group.schools'),
      summary: t(`library.mc.school.${sc.toLowerCase()}`, { n: mine.length }),
      preview: { type: 'note', icon: `school-${sc.toLowerCase()}`, rules: 'maleficCurses' },
      art: [],
      data: { school: sc, expansion: 'malefic-curses', cards: mine.map((c) => c.id) },
      related: mine.map((c) => ({ section, id: c.id, label: cardName(c.id) })),
    });
  }
  for (const c of cards) {
    const card = base.find((e) => e.section === 'cards' && e.id === c.id)!;
    const marker = MC_MARKERS.find((mk) => mk.card === c.id);
    out.push({
      ...card,
      section,
      group: t(`school.${c.school}`),
      related: [{ section: 'cards', id: c.id, label: t('library.mc.related.allCards') }, ...(marker ? [{ section, id: marker.id, label: t('library.mc.related.marker') }] : []), ...card.related],
    });
  }
  for (const mk of MC_MARKERS) {
    if (!cards.some((c) => c.id === mk.card)) continue;
    const obj = mk.object ? base.find((e) => e.section === 'objects' && e.id === mk.object) : undefined;
    out.push({
      section,
      id: mk.id,
      name: obj?.name ?? cardName(mk.card),
      group: t('library.mc.group.markers'),
      summary: t(`library.mc.marker.${mk.id}`),
      // the Chaos and Necromancy creations show their own models (tools/blender/mc_props.py)
      preview: obj?.preview ?? (model(mk.id) ? { type: 'piece', piece: mk.id, model: mk.id } : { type: 'note', rules: 'maleficCurses' }),
      art: obj?.art ?? arts([model(mk.id)]),
      data: { marker: mk.id, card: mk.card },
      related: [{ section, id: mk.card, label: cardName(mk.card) }, ...(obj ? [{ section: 'objects' as LibSection, id: obj.id, label: t('library.mc.related.object') }] : [])],
    });
  }
  for (const n of MC_NOTES)
    out.push({
      section,
      id: `rule-${n.id}`,
      name: t(`library.mc.rule.${n.id}`),
      group: t('library.mc.group.rules'),
      summary: t(`rules.maleficCurses.p${n.p}`),
      preview: { type: 'note', rules: 'maleficCurses', card: n.card, icon: n.icon },
      art: [],
      data: { rules: 'maleficCurses', paragraph: n.p },
      related: n.card ? [{ section: 'cards', id: n.card, label: cardName(n.card) }] : [],
    });
  return out;
}

const BF_SCHOOLS = ['Mythology', 'Totem', 'Draconic'];
/** The creatures: summon card, printed speed (null: its own rule) and life (Bestial Forces). */
const BF_CREATURES: { kind: string; card: string; speed: number | null; life: number }[] = [
  { kind: 'grendel', card: 'mythology-summon-grendel', speed: 3, life: 6 },
  { kind: 'genie', card: 'mythology-summon-genie', speed: 3, life: 4 },
  { kind: 'boggart', card: 'mythology-summon-boggart', speed: 4, life: 2 },
  { kind: 'minotaur', card: 'mythology-summon-minotaur', speed: null, life: 4 },
  { kind: 'totem-spirit', card: 'totem-summon-totem-spirit', speed: 3, life: 4 },
  { kind: 'drake', card: 'draconic-summon-drake', speed: 3, life: 5 },
];
const BF_SPIRITS = ['bear', 'cat', 'owl', 'raven', 'serpent', 'wolf'];
/** Rules notes: each is a paragraph of the rules reference's Bestial Forces section (rules.bestialForces.pN). */
const BF_NOTES: { id: string; p: number; card?: string; icon?: string }[] = [
  { id: 'summoning', p: 2, card: 'mythology-summon-grendel' },
  { id: 'activating', p: 3, card: 'mythology-summon-genie' },
  { id: 'creature-moves', p: 4, card: 'mythology-summon-boggart' },
  { id: 'creature-attacks', p: 5, card: 'mythology-summon-minotaur' },
  { id: 'targeting-creatures', p: 6 },
  { id: 'creature-death', p: 7 },
  { id: 'transforming', p: 10, icon: 'trait-transformation' },
  { id: 'counting-totems', p: 12 },
  { id: 'relics', p: 13, card: 'mythology-eye-of-horus' },
];

/** The Bestial Forces section (wiz-war-pjh.1.12): schools, cards, creatures (3D), Totem spirits, relics, rules notes. */
function bestialForcesEntries(base: LibEntry[]): LibEntry[] {
  const section: LibSection = 'bestial-forces';
  const cards = playableCards().filter((c) => c.expansion === 'bestial-forces');
  const out: LibEntry[] = [];
  for (const sc of BF_SCHOOLS) {
    const mine = cards.filter((c) => c.school === sc);
    if (!mine.length) continue;
    out.push({
      section,
      id: `school-${sc.toLowerCase()}`,
      name: t(`school.${sc}`),
      group: t('library.mc.group.schools'),
      summary: t(`library.bf.school.${sc.toLowerCase()}`, { n: mine.length }),
      preview: { type: 'note', icon: `school-${sc.toLowerCase()}`, rules: 'bestialForces' },
      art: [],
      data: { school: sc, expansion: 'bestial-forces', cards: mine.map((c) => c.id) },
      related: mine.map((c) => ({ section, id: c.id, label: cardName(c.id) })),
    });
  }
  for (const c of cards) {
    const card = base.find((e) => e.section === 'cards' && e.id === c.id);
    if (!card) continue;
    const cr = BF_CREATURES.find((x) => x.card === c.id);
    out.push({
      ...card,
      section,
      group: c.traits.includes('Relic') ? t('library.bf.group.relics') : t(`school.${c.school}`),
      related: [
        { section: 'cards', id: c.id, label: t('library.mc.related.allCards') },
        ...(cr ? [{ section, id: `creature-${cr.kind}`, label: t('library.bf.related.creature') }] : []),
        ...(c.id.startsWith('totem-spirit-of-the-') ? [{ section, id: c.id.replace('totem-', ''), label: t('library.bf.related.spirit') }] : []),
        ...card.related,
      ],
    });
  }
  for (const cr of BF_CREATURES) {
    if (!cards.some((c) => c.id === cr.card)) continue;
    const id = `creature-${cr.kind}`;
    out.push({
      section,
      id,
      name: t('library.bf.creatureName', { kind: cr.kind }),
      group: t('library.bf.group.creatures'),
      summary: t(`library.bf.creature.${cr.kind}`, { speed: cr.speed ?? '~', life: cr.life }),
      // the stand-in figure until its model is approved, then the model (assets/models/creature-<kind>.glb)
      preview: { type: 'piece', piece: id, model: id },
      art: arts([model(id)]),
      data: { creature: cr.kind, card: cr.card, speed: cr.speed, life: cr.life },
      related: [{ section, id: cr.card, label: cardName(cr.card) }],
    });
  }
  for (const sp of BF_SPIRITS) {
    const card = `totem-spirit-of-the-${sp}`;
    if (!cards.some((c) => c.id === card)) continue;
    const id = `spirit-of-the-${sp}`;
    out.push({
      section,
      id,
      name: cardName(card),
      group: t('library.bf.group.spirits'),
      summary: t(`library.bf.spirit.${sp}`),
      preview: { type: 'piece', piece: id, model: id },
      art: arts([model(id)]),
      data: { spirit: sp, card },
      related: [{ section, id: card, label: cardName(card) }],
    });
  }
  for (const n of BF_NOTES)
    out.push({
      section,
      id: `rule-${n.id}`,
      name: t(`library.bf.rule.${n.id}`),
      group: t('library.mc.group.rules'),
      summary: t(`rules.bestialForces.p${n.p}`),
      preview: { type: 'note', rules: 'bestialForces', card: n.card, icon: n.icon },
      art: [],
      data: { rules: 'bestialForces', paragraph: n.p },
      related: n.card ? [{ section: 'cards', id: n.card, label: cardName(n.card) }] : [],
    });
  return out;
}

/** The Left out section (wiz-war-420k.15), from data/library/left-out.json: a reason each, and the 8th edition cards that cover the idea. */
function leftOutEntries(): LibEntry[] {
  const all = [...LEFT_OUT.cards.map((x) => ({ ...x, kind: 'card' })), ...LEFT_OUT.rules.map((x) => ({ ...x, kind: 'rule' }))];
  return all.map((x) => ({
    section: 'left-out',
    id: `${x.kind}-${x.id}`,
    name: t(`library.leftOut.${x.kind}.${x.id}`),
    group: t(`library.leftOut.why.${x.why}`),
    summary: t(`library.leftOut.reason.${x.id}`),
    preview: { type: 'note' },
    art: [],
    data: x,
    related: x.covers.map((id) => ({ section: 'cards' as LibSection, id, label: t('library.leftOut.covers', { card: cardName(id) }) })),
  }));
}

/** Rules notes: each is a paragraph of the rules reference's Classic Grimoire section (rules.classicGrimoire.pN). */
const CG_NOTES: { id: string; p: number }[] = [
  { id: 'seams', p: 2 },
  { id: 'lairs', p: 3 },
  { id: 'shadow', p: 4 },
  { id: 'drag', p: 5 },
  { id: 'counters', p: 6 },
];

/** The Classic Grimoire section (specs/019, 420k.13): its school, its cards and rules notes. */
function grimoireEntries(base: LibEntry[]): LibEntry[] {
  const section: LibSection = 'classic-grimoire';
  const cards = playableCards().filter((c) => c.expansion === 'classic-grimoire');
  if (!cards.length) return [];
  const out: LibEntry[] = [
    {
      section,
      id: 'school-grimoire',
      name: t('school.Grimoire'),
      group: t('library.mc.group.schools'),
      summary: t('library.cg.school.grimoire', { n: cards.length }),
      preview: { type: 'note', rules: 'classicGrimoire' },
      art: [],
      data: { school: 'Grimoire', expansion: 'classic-grimoire', cards: cards.map((c) => c.id) },
      related: cards.map((c) => ({ section, id: c.id, label: cardName(c.id) })),
    },
  ];
  for (const c of cards) {
    const card = base.find((e) => e.section === 'cards' && e.id === c.id);
    if (!card) continue;
    out.push({ ...card, section, group: t('school.Grimoire'), related: [{ section: 'cards', id: c.id, label: t('library.mc.related.allCards') }, ...card.related] });
  }
  // the Wall of Shadow's veil on a border line (tools/blender/gr_bake.py)
  if (cards.some((c) => c.id === 'grimoire-wall-of-shadow'))
    out.push({
      section,
      id: 'edge-shadow',
      name: t('board.wallOfShadow'),
      group: t('library.mc.group.markers'),
      summary: t('library.cg.marker.edge-shadow'),
      preview: model('edge-shadow') ? { type: 'piece', piece: 'edge-shadow', model: 'edge-shadow' } : { type: 'note', rules: 'classicGrimoire' },
      art: arts([model('edge-shadow')]),
      data: { marker: 'edge-shadow', card: 'grimoire-wall-of-shadow' },
      related: [{ section, id: 'grimoire-wall-of-shadow', label: cardName('grimoire-wall-of-shadow') }],
    });
  for (const n of CG_NOTES)
    out.push({
      section,
      id: `rule-${n.id}`,
      name: t(`library.cg.rule.${n.id}`),
      group: t('library.mc.group.rules'),
      summary: t(`rules.classicGrimoire.p${n.p}`),
      preview: { type: 'note', rules: 'classicGrimoire' },
      art: [],
      data: { rules: 'classicGrimoire', paragraph: n.p },
      related: [],
    });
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

/** Which product an entry belongs to: 'base', or an expansion id (cards only; other entries are base). */
export type ExpansionFilter = 'all' | 'base' | 'malefic-curses' | 'bestial-forces' | 'classic-grimoire' | 'ninth-deck';
/** The 9th edition deck's cards (specs/019 §7), for the Library's filter. */
const NINTH_COPIES = new Map((ninthDeck as { cards: { id: string; copies: number }[] }).cards.map((c) => [c.id, c.copies]));
const NINTH_DECK = new Set(NINTH_COPIES.keys());
export const entryExpansion = (e: LibEntry): string =>
  e.section === 'malefic-curses' || e.section === 'bestial-forces' || e.section === 'classic-grimoire' ? e.section : (e.section === 'cards' && (e.data as { expansion?: string })?.expansion) || 'base';

export function matches(e: LibEntry, query: string, filter: ArtFilter, expansion: ExpansionFilter = 'all'): boolean {
  if (filter !== 'all' && artStatus(e) !== filter) return false;
  if (expansion === 'ninth-deck') {
    if (e.section !== 'cards' || !NINTH_DECK.has(e.id)) return false;
  } else if (expansion !== 'all' && entryExpansion(e) !== expansion) return false;
  const q = query.trim().toLowerCase();
  return !q || `${e.name} ${e.group} ${e.summary} ${e.id}`.toLowerCase().includes(q);
}

/** Overall art progress across the whole manifest. */
export function artProgress() {
  // tokens drawn from a model aren't separate art; their models are counted
  const all = ART_MANIFEST.entries.filter((a) => !(a.kind === 'token' && a.from));
  const problems = new Set(artReleaseProblems(ART_MANIFEST).map((p) => p.split(' ')[0]));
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

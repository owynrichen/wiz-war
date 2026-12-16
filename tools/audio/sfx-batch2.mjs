// Sound effects batch 2 (wiz-war-nzy.6): shields, counters, traps, treasure, items, walls, doors, portals, transform,
// teleport, swap, the punch, the energy boost, the rest of the Library's spell effects, and the lasting effects' loops
// on the ambience bus. Natural and organic: Stable Audio Open prompted as recorded foley (three seeds each, in
// audio/raw/stable-audio/<id>/<seed>.flac, made by `node tools/audio/stable-audio.mjs --set batch2`), and Kenney CC0
// for the mundane ones. `node tools/audio/sa-pick.mjs batch2` writes the default seeds to sfx-batch2-picks.json
// (edit by hand after listening: review/audio/batch2/index.html). tools/audio-process.mjs masters and packs them with
// batch 1.
import { existsSync, readFileSync } from 'node:fs';

const FOLEY = 'real foley field recording, natural organic acoustic sound, close microphone, high quality, isolated, no music';
export const NEGATIVE = 'synth, synthesizer, electronic, sci-fi, laser, 8-bit, chiptune, digital, video game, beeps, bleeps, cartoon, music, speech, voice, low quality, distortion, clipping';
export const SEEDS = [7707, 8808, 9909];

const f = (prompt, seconds = 1.5, o = {}) => ({ prompt: `${prompt}, ${FOLEY}`, seconds, expect: 'start', ...o });
/** Stable Audio prompts by sound id; `sheet` is where the sound is packed */
export const SA2 = {
  // counters and shields
  shield: f('a large round metal shield raised quickly, soft metallic ring and a whoosh of air'),
  'full-shield': f('a heavy bronze bell softly struck, warm long ringing hum', 2.5),
  ward: f('a wet finger circling the rim of a wine glass, pure singing glass tone', 2),
  negate: f('a candle flame snuffed out with a puff of breath, soft fizzle and smoke'),
  'anti-anti': f('a match struck and a candle wick catching flame'),
  absorb: f('a strong gust of wind sucked into an empty glass bottle, ending with a cork pop'),
  backlash: f('a long leather whip cracking and a rope snapping back taut'),
  dispel: f('soap bubbles popping and a soft gust of breath blowing dust away'),
  fizzle: f('a lit match dropped into water, short fizzle', 1),
  mark: f('chalk scratched quickly on a slate board', 1),
  'energy-boost': f('a fireplace bellows pumped and the hearth fire flaring up'),
  meditate: f('a singing bowl struck softly, long calm ring', 2.5),
  featherweight: f('a bird flapping its wings and taking off, feathers fluttering'),
  // area spells
  storm: f('a howling gust of wind with a distant rumble of thunder', 2.5),
  gravity: f('a deep rumble of heavy stone settling, the ground groaning', 2),
  rotate: f('a heavy stone millstone turning and grinding', 2.5),
  spikes: f('sharp rocks bursting up out of the ground, stone cracking and gravel'),
  link: f('a heavy iron chain rattling and pulled taut'),
  decay: f('dry wood creaking and rotting, crumbling bark and a hollow breath of wind', 2),
  // clouds, weather, auras and movement
  dust: f('a sack of flour dropped on the floor, a soft puff of dust', 1),
  mist: f('steam hissing from a kettle, soft vapour'),
  wind: f('a quick strong gust of wind swooshing past'),
  vanish: f('a heavy cloak swished through the air and a soft whoosh fading away', 1.2),
  dash: f('quick light running footsteps on stone and a whoosh', 1.2),
  teleport: f('a sudden rush of air and a deep pop of air pressure', 1),
  swap: f('two quick whooshes of cloth passing each other', 1),
  transform: f('creaking bones and stretching leather, a squishy squelch'),
  portal: f('a whirlpool swirling, rushing water and a vortex of wind', 2),
  // walls, plants and goo
  'wall-rise': f('a heavy stone slab grinding up out of the ground with a rumble', 2),
  'wall-smash': f('a stone wall smashed with a sledgehammer, bricks and rubble falling', 2),
  vines: f('leaves rustling and branches creaking as plants grow fast'),
  glue: f('thick sticky goo squelching and stretching', 1.2),
  solvent: f('acid fizzing and sizzling on stone, bubbling hiss'),
  // mentalism and items
  sizzle: f('meat sizzling in a hot pan, short', 1.2),
  petrify: f('stone cracking and grinding, gravel crumbling'),
  creature: f('a small animal scurrying, tiny claws skittering on stone', 1.2),
  boom: f('a firecracker bang and small stones scattering', 1.2),
  drain: f('a glass crystal ringing with a liquid gurgling drain'),
  'gem-pulse': f('a quartz crystal glass resonating, soft warm hum'),
  powder: f('a handful of powder thrown, a soft dusty puff', 1),
  // Hexcraft (Malefic Curses, wiz-war-pjh.1.16): a hex drawn into the floor, and a hex springing on whoever enters
  'hex-place': f('a piece of chalk scraping a circle on a stone floor, then a low hollow whisper of wind and a soft resonant hum settling', 1.5),
  'hex-trigger': f('a sudden sharp gasp of wind and a deep wooden knock, a dry crackle of burning paper and a low eerie ringing of a struck glass', 1.5),
  // the big die (wiz-war-v0yq): a bone d4 thrown, tumbling and clattering to a stop on a wooden table (turned down;
  // the sfx-dice sheet is now recordings, tools/audio/sfx-dice.mjs)
  'die-tumble': f('a single small bone die thrown onto a wooden tabletop, rolling and clattering a few times, then settling to a stop', 1.2),
  // Malefic Curses (wiz-war-pjh.1.18): the three schools' cast swells and the Chaos and Necromancy effects
  'cast-hexcraft': f('a witch whispering an incantation over a bubbling cauldron, a hollow wooden knock and a low resonant hum swelling', 2.5, { expect: 'swell' }),
  'cast-chaos': f('a handful of glass marbles and wind chimes tumbling, a music box spring twanging and a rising whoosh of wind', 2.5, { expect: 'swell' }),
  'cast-necromancy': f('a cold wind moaning through a crypt, old bones rattling and a deep stone door groaning open', 2.5, { expect: 'swell' }),
  prismatic: f('a crystal glass prism ringing, shimmering wind chimes and a soft rush of air', 1.5),
  'chaos-burst': f('a glass bottle shattering and sparkling shards tinkling across a stone floor with a pop', 1.5),
  bones: f('a pile of dry old bones and wooden sticks clattering and rattling as they tumble', 1.5),
  'skull-scream': f('a howling gust of wind through a narrow cave and a hollow wooden rattle, rushing past', 1.5),
  ghost: f('a long hollow moan of wind through a broken window and cloth sheets flapping', 2),
  'life-drain': f('a deep slow gurgling drain of water through a pipe and a long exhaled breath', 1.5),
  // Mythology creatures and relics (wiz-war-pjh.1.21): each creature's summon, attack, hit and death
  'cast-mythology': f('a deep bronze temple gong, a choir-like swell of wind through marble columns and a distant roll of thunder', 2.5, { expect: 'swell' }),
  'grendel-summon': f('a huge creature rising out of a bog, thick mud sucking and splashing, a deep guttural growl', 2),
  'grendel-attack': f('a heavy two-handed smash on a stone floor, a deep beastly roar and a thud', 1.2),
  'grendel-hit': f('a deep pained grunt of a big beast and a wet slap', 1),
  'grendel-death': f('a long deep groaning roar fading away and a heavy body collapsing into wet mud', 2),
  'genie-summon': f('a cork popping from a brass lamp and a great rushing swirl of smoke rising with a shimmering chime', 2),
  'genie-attack': f('a sharp rushing whoosh of air and a booming magical burst like a gust slamming a door', 1.2),
  'genie-hit': f('a short surprised exhale and a puff of smoke dispersing with a soft metallic ring', 1),
  'genie-death': f('a long whoosh of smoke being sucked back into a brass lamp ending in a small clink', 2),
  'boggart-summon': f('old floorboards creaking and popping up, a mischievous little giggle and a scurry', 1.5),
  'boggart-attack': f('a quick scuffle, a small slap and a cheeky snicker', 1),
  'boggart-hit': f('a small squeaky yelp and a soft tumble on wood', 1),
  'boggart-death': f('a little wail fading away and a puff of dust settling on old floorboards', 1.5),
  'minotaur-summon': f('heavy hooves stamping on stone, a deep bull snort and a low bellow echoing in a stone corridor', 2),
  'minotaur-attack': f('a heavy axe swung through the air and biting into wood with a bull snort', 1.2),
  'minotaur-hit': f('a deep bull grunt and a heavy hoof stumbling on stone', 1),
  'minotaur-death': f('a long dying bull bellow, a heavy body falling and a metal axe clattering on stone', 2),
  'relic-pickup': f('a warm bright golden chime and a soft sparkle of small bells', 1.2),
  'hammer-throw': f('a heavy hammer spinning through the air with a crackle of electricity, a thunder crack on impact and a whoosh returning', 1.8),
  'sandals-whoosh': f('a quick fluttering of small feathered wings and a fast rushing whoosh of air', 1),
  'astrolabe-reroll': f('a brass mechanism ticking and whirring as gears turn, then a soft clear bell chime', 1.5),
  // Classic Grimoire (wiz-war-420k.11, specs/019-classic-grimoire §2): the school's cast swell and its cards' cues
  'cast-grimoire': f('heavy old book pages riffling and a leather cover thumping shut, a low warm hum swelling', 2.5, { expect: 'swell' }),
  'lair-whoosh': f('a deep low whoosh of air swirling through a tunnel, rushing past', 1.5),
  'seam-slam': f('a heavy wooden door slamming shut in a huge stone hall, with a long echoing reverb', 2),
  'portal-chime': f('a rising sequence of clear crystal chimes and a soft rush of air opening up', 1.5),
  'wave-crash': f('a big ocean wave crashing and splashing onto rocks, foam hissing back', 2),
  'shadow-hiss': f('a soft long hiss of cold air and dry cloth rustling, fading', 1.5),
  'lock-clank': f('a heavy iron padlock springing open and clanking onto a stone floor', 1),
  'shrink-zip': f('a quick descending whistle sliding down in pitch, like a slide whistle, ending in a small pop', 1),
  'ugly-shriek': f('a short shrill startled shriek of a woman, echoing', 1),
  'dagger-throw': f('a small knife whooshing through the air and thunking into a wooden board', 1),
  'chain-rattle': f('a heavy iron chain rattling and dragging across a stone floor', 1.5),
  'mirror-chime': f('a bright ringing of a struck glass bell and a shimmering sweep', 1.5),
  'power-run': f('a fast thumping heartbeat under quick running footsteps on stone', 1.5),
  // Totem and Draconic (Bestial Forces, wiz-war-pjh.1.23/1.24): the schools' swells, their creatures and card cues
  'cast-totem': f('a deep wooden drum beating slowly with a low chanting hum and a rattle of bone beads swelling', 2.5, { expect: 'swell' }),
  'cast-draconic': f('a low rumbling dragon growl rising into a roar of fire, embers crackling', 2.5, { expect: 'swell' }),
  'totem-spirit-summon': f('heavy wooden thuds as a great carved log rises from the earth, a deep hollow drum boom and a rush of wings', 2),
  'totem-spirit-attack': f('a heavy wooden club smashing down with a hollow knock and a whoosh of wings', 1.2),
  'totem-spirit-hit': f('a hollow wooden crack and creak of an old tree trunk', 1),
  'totem-spirit-death': f('a big wooden log creaking, splitting and toppling to the ground with a heavy thud, a fading drum', 2),
  'drake-summon': f('big leathery wings beating down from the sky and a heavy landing thump with a short snarl', 2),
  'drake-attack': f('a dragon roar with a burst of fire breath whooshing and crackling', 1.5),
  'drake-hit': f('a short pained reptile shriek and a hiss', 1),
  'drake-death': f('a long falling dragon wail, wings flapping weakly and a heavy body thudding down', 2),
  'spirit-appear': f('a soft glowing shimmer of wind chimes and a breathy animal call echoing', 1.5),
  'feral-strike': f('a beast snarl and a quick rake of claws tearing cloth', 1),
  'primal-scream': f('a wild human scream joined by howling wolves and a roaring bear, echoing', 2),
  'ancestors-wrath': f('deep ghostly voices chanting and a blast of rushing spirit wind with a drum hit', 2),
  'flame-breath': f('a roaring torrent of fire breath whooshing out and crackling', 1.5),
  'dragon-bite': f('huge jaws snapping shut with a crunch and a growl', 1),
  'talon-rake': f('three fast sharp claw slashes through the air and a scrape', 1),
  'tail-slap': f('a heavy whip-like swoosh and a meaty slap thud', 1),
  'wing-strike': f('a great rush of beating wings swooping down and a heavy body slam', 1.5),
  // the lasting effects' loops (ambience bus)
  'fog-loop': f('soft wind blowing over an empty moor, hollow and low, steady', 6, { loop: true }),
  'flood-loop': f('water lapping and trickling in a flooded stone cellar, steady', 6, { loop: true }),
  'fire-wall-loop': f('a large bonfire roaring and crackling, steady', 6, { loop: true }),
  'flies-loop': f('a swarm of buzzing flies, steady', 6, { loop: true }),
};

const PICKS_FILE = new URL('./sfx-batch2-picks.json', import.meta.url);
/** batch 2 joins the build once its candidates are scored (tools/audio/sa-pick.mjs batch2 writes the picks) */
export const READY = existsSync(PICKS_FILE);
export const PICKS2 = READY ? JSON.parse(readFileSync(PICKS_FILE, 'utf8')) : {};
const seedOf = (id) => PICKS2[id] ?? SEEDS[0];

const AMBIENT_LOOP = { from: 1, length: 4, xfade: 0.6 };
/** a Stable Audio one-shot or loop (its tail is padded with near-silence, so it is trimmed harder) */
export function saSprite(id, seed = seedOf(id), lufs = -16) {
  const s = SA2[id];
  if (s.loop) return { layers: [{ sa: id, seed, trim: [AMBIENT_LOOP.from, AMBIENT_LOOP.length + AMBIENT_LOOP.xfade] }], lufs: -24, rev: 0, loop: true, xfade: AMBIENT_LOOP.xfade, sa: true };
  return { layers: [{ sa: id, seed }], lufs, rev: 0.05, tail: -50, fadeOut: 0.12, sa: true };
}
const k = (path, o = {}) => ({ k: path, ...o });
const spells = [
  'shield',
  'full-shield',
  'ward',
  'negate',
  'anti-anti',
  'absorb',
  'backlash',
  'dispel',
  'fizzle',
  'mark',
  'energy-boost',
  'meditate',
  'featherweight',
  'storm',
  'gravity',
  'rotate',
  'spikes',
  'link',
  'decay',
];
const moves = [
  'dust',
  'mist',
  'wind',
  'vanish',
  'dash',
  'teleport',
  'swap',
  'transform',
  'portal',
  'wall-rise',
  'wall-smash',
  'vines',
  'glue',
  'solvent',
  'sizzle',
  'petrify',
  'creature',
  'boom',
  'drain',
  'gem-pulse',
  'powder',
  'hex-place',
  'hex-trigger',
];
/** Malefic Curses sounds (sheet sfx-curses) */
export const CURSES = ['cast-hexcraft', 'cast-chaos', 'cast-necromancy', 'prismatic', 'chaos-burst', 'bones', 'skull-scream', 'ghost', 'life-drain'];
/** Mythology creature and relic sounds (sheet sfx-creatures) */
export const CREATURES = [
  ...['grendel', 'genie', 'boggart', 'minotaur'].flatMap((c) => ['summon', 'attack', 'hit', 'death'].map((a) => `${c}-${a}`)),
  'relic-pickup',
  'hammer-throw',
  'sandals-whoosh',
  'cast-mythology',
  'astrolabe-reroll',
];
/** Classic Grimoire sounds (wiz-war-420k.11, sheet sfx-grimoire) */
export const GRIMOIRE = [
  'cast-grimoire',
  'lair-whoosh',
  'seam-slam',
  'portal-chime',
  'wave-crash',
  'shadow-hiss',
  'lock-clank',
  'shrink-zip',
  'ugly-shriek',
  'dagger-throw',
  'chain-rattle',
  'mirror-chime',
  'power-run',
];
/** Totem and Draconic sounds (wiz-war-pjh.1.23/1.24, sheet sfx-bestial) */
export const BESTIAL = [
  'cast-totem',
  'cast-draconic',
  ...['totem-spirit', 'drake'].flatMap((c) => ['summon', 'attack', 'hit', 'death'].map((a) => `${c}-${a}`)),
  'spirit-appear',
  'feral-strike',
  'primal-scream',
  'ancestors-wrath',
  'flame-breath',
  'dragon-bite',
  'talon-rake',
  'tail-slap',
  'wing-strike',
];
const LOUD = { 'wall-smash': -13, boom: -13, spikes: -14, 'wall-rise': -14, backlash: -15, teleport: -15 };

export const SHEETS2 = {
  'sfx-spells': { bus: 'sfx', channels: 1, sprites: Object.fromEntries(spells.map((id) => [id, saSprite(id, undefined, LOUD[id])])) },
  'sfx-effects': { bus: 'sfx', channels: 1, sprites: Object.fromEntries(moves.map((id) => [id, saSprite(id, undefined, LOUD[id])])) },
  'sfx-objects': {
    bus: 'sfx',
    channels: 1,
    sprites: {
      'punch-1': { layers: [k('impact-sounds/impactPunch_medium_000'), k('rpg-audio/cloth1', { gain: 0.4 })], lufs: -12, rev: 0.1 },
      'punch-2': { layers: [k('impact-sounds/impactPunch_medium_003'), k('rpg-audio/cloth3', { gain: 0.4 })], lufs: -12, rev: 0.1 },
      'treasure-pickup': { layers: [k('rpg-audio/handleCoins'), k('rpg-audio/clothBelt', { gain: 0.5, delay: 0.1 })], lufs: -15, rev: 0.12 },
      'treasure-drop': { layers: [k('impact-sounds/impactMetal_heavy_000'), k('rpg-audio/handleCoins2', { gain: 0.5, delay: 0.05 })], lufs: -14, rev: 0.15 },
      'treasure-score': { layers: [k('impact-sounds/impactBell_heavy_000'), k('rpg-audio/handleCoins', { gain: 0.7, delay: 0.15 })], lufs: -13, rev: 0.2 },
      'item-use': { layers: [k('rpg-audio/handleSmallLeather'), k('rpg-audio/beltHandle1', { gain: 0.6, delay: 0.12 })], lufs: -17, rev: 0.1 },
      'trap-set': { layers: [k('rpg-audio/metalLatch'), k('rpg-audio/metalClick', { delay: 0.25 })], lufs: -16, rev: 0.12 },
      'trap-snap': { layers: [k('impact-sounds/impactMetal_heavy_002'), k('impact-sounds/impactPlate_heavy_000', { gain: 0.6 })], lufs: -12, rev: 0.15 },
      'door-seal': { layers: [k('rpg-audio/doorClose_4'), k('rpg-audio/metalLatch', { delay: 0.3 })], lufs: -15, rev: 0.15 },
      'door-create': { layers: [k('rpg-audio/creak1'), k('impact-sounds/impactWood_medium_000', { delay: 0.4 })], lufs: -15, rev: 0.15 },
      lockpick: { layers: [k('rpg-audio/metalClick'), k('rpg-audio/metalClick', { delay: 0.18, gain: 0.7 }), k('rpg-audio/metalLatch', { delay: 0.45 })], lufs: -16, rev: 0.1 },
      blade: { layers: [k('rpg-audio/drawKnife1'), k('rpg-audio/knifeSlice', { delay: 0.2 })], lufs: -14, rev: 0.1 },
      tacks: {
        layers: [k('impact-sounds/impactTin_medium_000'), k('impact-sounds/impactTin_medium_001', { delay: 0.06, gain: 0.8 }), k('impact-sounds/impactTin_medium_002', { delay: 0.13, gain: 0.6 })],
        lufs: -16,
        rev: 0.1,
      },
      shatter: { layers: [k('impact-sounds/impactGlass_heavy_000')], lufs: -14, rev: 0.15 },
      'crate-drop': { layers: [k('impact-sounds/impactWood_heavy_000')], lufs: -14, rev: 0.15 },
      bonk: { layers: [k('impact-sounds/impactPlank_medium_000')], lufs: -13, rev: 0.1 },
      snatch: { layers: [k('rpg-audio/cloth2'), k('rpg-audio/cloth4', { delay: 0.08, gain: 0.6 })], lufs: -17, rev: 0.08 },
      'fools-gold': { layers: [k('rpg-audio/handleCoins2')], lufs: -16, rev: 0.12 },
    },
  },
  'sfx-curses': { bus: 'sfx', channels: 1, sprites: Object.fromEntries(CURSES.map((id) => [id, saSprite(id, undefined, LOUD[id])])) },
  'sfx-creatures': { bus: 'sfx', channels: 1, sprites: Object.fromEntries(CREATURES.map((id) => [id, saSprite(id, undefined, LOUD[id])])) },
  'sfx-grimoire': { bus: 'sfx', channels: 1, sprites: Object.fromEntries(GRIMOIRE.map((id) => [id, saSprite(id, undefined, LOUD[id])])) },
  'sfx-bestial': {
    bus: 'sfx',
    channels: 1,
    sprites: Object.fromEntries(
      BESTIAL.map((id) => [
        id,
        // Owyn picked the Winged Strike set's 7707 (a heavy whip-like swoosh and slam) for Tail Slap (2026-12-16)
        id === 'tail-slap' ? { ...saSprite('wing-strike', 7707, LOUD[id]), layers: [{ sa: 'wing-strike', seed: 7707 }] } : saSprite(id, undefined, LOUD[id]),
      ]),
    ),
  },
  'sfx-ambience': { bus: 'ambience', channels: 1, sprites: Object.fromEntries(['fog-loop', 'flood-loop', 'fire-wall-loop', 'flies-loop'].map((id) => [id, saSprite(id)])) },
};

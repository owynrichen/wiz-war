// Stable Audio Open 1.0 sounds (wiz-war-nzy.2): the magical and organic sounds of batch 1, regenerated in ComfyUI
// (tools/comfy/workflows/stable-audio-sfx.api.json) by tools/audio/stable-audio.mjs, then mastered by
// tools/audio-process.mjs like the rest. Each sound has three candidates from fixed seeds; `pick` is the default
// chosen by tools/audio/sa-pick.mjs's objective checks (onset, envelope, no clipping) and can be overridden by hand
// after listening (review/audio/batch1-sa/index.html on the share). Candidates live on the share in
// audio/raw/stable-audio/<id>/<seed>.flac.
//
// Licence: Stable Audio Open 1.0 is under the Stability AI Community License (non-commercial use and small
// businesses; Wiz-War is never monetised, so it qualifies).
export const MODEL = 'Stable Audio Open 1.0';
export const LICENCE = 'Stable Audio Open 1.0 (Stability AI Community License)';
export const SETTINGS = { steps: 100, cfg: 7, sampler: 'dpmpp_3m_sde_gpu', scheduler: 'exponential', encoder: 't5-base (stable_audio)' };
export const SEEDS = [1101, 2202, 3303];

const STYLE = 'whimsical painterly fantasy board game, cute chibi wizard, cartoon magic sound effect, clean, crisp, high quality, isolated, no music';
export const NEGATIVE = 'speech, voice, vocals, singing, drums, beat, low quality, lo-fi, noise, hiss, hum, distortion, clipping, muffled, crowd, ambience';

/** id: { prompt, seconds (generated length), expect: where the onset should be ('start' | 'swell'), pick } */
export const SA = {
  'cast-alchemy': { prompt: `bubbling potion flask, glass clinks and fizzing magical bubbles rising into a sparkling swell, ${STYLE}`, seconds: 2.5, expect: 'swell' },
  'cast-conjuring': { prompt: `bright magical summoning shimmer, rising chimes and a warm glowing whoosh, ${STYLE}`, seconds: 2.5, expect: 'swell' },
  'cast-elemental': { prompt: `elemental spell charge, rushing wind and rumbling earth rising into a roar of fire, ${STYLE}`, seconds: 2.5, expect: 'swell' },
  'cast-mentalism': { prompt: `eerie psychic mind spell, wavering ethereal tones and a whispering shimmer rising, ${STYLE}`, seconds: 2.5, expect: 'swell' },
  'cast-mutation': { prompt: `wobbly transformation spell, squishy stretching bending growl and gurgle rising, ${STYLE}`, seconds: 2.5, expect: 'swell' },
  'cast-thaumaturgy': { prompt: `holy arcane spell, pure ringing bells and a choir-like shimmer swelling, ${STYLE}`, seconds: 2.5, expect: 'swell' },
  'cast-cantrip': { prompt: `tiny magic sparkle, small twinkle of fairy dust, short, ${STYLE}`, seconds: 1.5, expect: 'start' },
  heal: { prompt: `healing spell, gentle rising sparkling chimes and a warm soft glow, ${STYLE}`, seconds: 2.5, expect: 'start' },
  death: { prompt: `cartoon defeat sting, a soft magical poof and a sad descending low tone fading away, ${STYLE}`, seconds: 3, expect: 'start' },
  stun: { prompt: `cartoon dizzy stun, bonk followed by circling tweeting stars, ${STYLE}`, seconds: 2, expect: 'start' },
  'fire-whoosh': { prompt: `fireball launch, quick fiery whoosh of flame, ${STYLE}`, seconds: 1.5, expect: 'start' },
  'fire-loop': { prompt: `steady crackling roaring flame burning, continuous fire loop, ${STYLE}`, seconds: 3, expect: 'start', loop: true },
  'fire-impact': { prompt: `fireball explosion impact, punchy fiery burst with crackling embers, ${STYLE}`, seconds: 2.5, expect: 'start' },
  'lightning-whoosh': { prompt: `lightning bolt cast, sharp electric zap charging, ${STYLE}`, seconds: 1.5, expect: 'start' },
  'lightning-loop': { prompt: `continuous buzzing crackling electricity, steady electric arc loop, ${STYLE}`, seconds: 3, expect: 'start', loop: true },
  'lightning-impact': { prompt: `lightning strike impact, loud electric crack and a short thunder boom, ${STYLE}`, seconds: 2.5, expect: 'start' },
  'water-whoosh': { prompt: `water bolt launch, quick splashy watery whoosh, ${STYLE}`, seconds: 1.5, expect: 'start' },
  'water-loop': { prompt: `continuous flowing bubbling water stream, steady gushing water loop, ${STYLE}`, seconds: 3, expect: 'start', loop: true },
  'water-impact': { prompt: `big water splash impact, a burst of water splashing on stone, ${STYLE}`, seconds: 2, expect: 'start' },
  'turn-start': { prompt: `gentle magical chime notification, two bright bell tones, your turn, ${STYLE}`, seconds: 2.5, expect: 'start' },
  'ui-toast': { prompt: `soft short magical ding notification, one small bell sparkle, ${STYLE}`, seconds: 1.5, expect: 'start' },
  win: { prompt: `short triumphant fantasy victory fanfare, plucked strings, bells and brass, happy, 3 seconds, cheerful`, seconds: 4, expect: 'start' },
  lose: { prompt: `short sad fantasy defeat jingle, descending plucked strings and a soft low tone, gentle, 3 seconds`, seconds: 4, expect: 'start' },
  'wall-thud': { prompt: `heavy stone block thud, a wall slamming down on a stone floor with dust and rubble, ${STYLE}`, seconds: 2, expect: 'start' },
};

// Natural pass (wiz-war-nzy.8): Owyn found the Fireball, water and lightning sounds "too computery", so these are
// prompted as recorded foley and field recordings, with a strong negative against anything synthetic. Their own seeds
// keep them apart from batch 1 in audio/raw/stable-audio/<id>/; a pick from NATURAL_SEEDS uses the NATURAL prompt.
const FOLEY = 'real foley field recording, natural organic acoustic sound, close microphone, high quality, isolated, no music';
export const NATURAL_NEGATIVE = 'synth, synthesizer, electronic, sci-fi, laser, 8-bit, chiptune, digital, video game, beeps, bleeps, cartoon, music, speech, voice, low quality, distortion, clipping';
export const NATURAL_SEEDS = [4404, 5505, 6606];
export const NATURAL = {
  'fire-whoosh': { prompt: `a burning torch swung fast through the air, whoosh of fire, ${FOLEY}`, seconds: 1.5, expect: 'start' },
  'fire-loop': { prompt: `campfire roaring and crackling, burning wood, steady fire, ${FOLEY}`, seconds: 3, expect: 'start', loop: true },
  'fire-impact': { prompt: `big fire burst igniting with a roar, flames flaring up and burning wood crackling, ${FOLEY}`, seconds: 2.5, expect: 'start' },
  'water-whoosh': { prompt: `a bucket of water thrown through the air, splashing swoosh, ${FOLEY}`, seconds: 1.5, expect: 'start' },
  'water-loop': { prompt: `water pouring and splashing from a jug, steady stream of water, ${FOLEY}`, seconds: 3, expect: 'start', loop: true },
  'water-impact': { prompt: `a wave crashing on rocks, big water splash and spray, ${FOLEY}`, seconds: 2, expect: 'start' },
  'lightning-whoosh': { prompt: `crackling static electricity discharge, sparks snapping, ${FOLEY}`, seconds: 1.5, expect: 'start' },
  'lightning-loop': { prompt: `continuous crackling static discharge, sparks and buzzing arcs of a real tesla coil, ${FOLEY}`, seconds: 3, expect: 'start', loop: true },
  'lightning-impact': { prompt: `a real close thunder crack followed by a rolling rumble of thunder, thunderstorm, ${FOLEY}`, seconds: 2.5, expect: 'start' },
};
/** The batch-1 picks the natural pass replaces, for the review page (review/audio/natural). */
export const BEFORE_NATURAL = {
  'fire-whoosh': 1101,
  'fire-loop': 1101,
  'fire-impact': 1101,
  'lightning-whoosh': 1101,
  'lightning-loop': null,
  'lightning-impact': 1101,
  'water-whoosh': 2202,
  'water-loop': 1101,
  'water-impact': 3303,
};

/** The prompt, negative and settings a candidate was made with (by its seed's set). */
export function promptFor(id, seed) {
  const natural = NATURAL_SEEDS.includes(seed) && NATURAL[id];
  return natural ? { ...NATURAL[id], negative: NATURAL_NEGATIVE, set: 'natural' } : { ...SA[id], negative: NEGATIVE, set: 'batch1' };
}

/**
 * The default picks: the seed used in the game for each sound (null keeps the batch-1 recipe). Filled in by
 * tools/audio/sa-pick.mjs; edit by hand to override after listening. wall-thud's pick replaces both variations
 * (the best two seeds, in order).
 */
// fire-whoosh and lightning-loop 6606: Owyn's picks (2026-12-01). fire-impact 6606 by hand (wiz-war-nzy.8): every natural candidate clips briefly, which sa-pick rejects; 6606 has the
// impact's shape (peak at once) and the crackle masks the clipping. Re-running `sa-pick natural` would drop it.
export const PICKS = {
  'cast-alchemy': 1101,
  'cast-conjuring': 1101,
  'cast-elemental': 1101,
  'cast-mentalism': 3303,
  'cast-mutation': 1101,
  'cast-thaumaturgy': 1101,
  'cast-cantrip': 1101,
  heal: 2202,
  stun: 1101,
  'fire-whoosh': 6606,
  'fire-loop': 4404,
  'fire-impact': 6606,
  'lightning-whoosh': 4404,
  'lightning-impact': 5505,
  'water-whoosh': 4404,
  'water-loop': 6606,
  'water-impact': 4404,
  'turn-start': 1101,
  'ui-toast': 1101,
  win: 2202,
  lose: 1101,
  'wall-thud': [1101, 2202],
  'lightning-loop': 6606,
};

// Sound effects batch 1 (wiz-war-nzy.2): the recipe for every sprite, read by tools/audio-process.mjs.
// A sprite is one or more layers mixed together: a Kenney CC0 file (`k: 'pack/name'`, from raw/kenney/ on the
// share) or a procedural source (`s`: an ffmpeg source filter chain, deterministic). Then the shared mastering:
// trim, fades, the room reverb, loudness and a true-peak limit (see audio-process.mjs).
//
// Kenney packs (CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/), downloaded from kenney.nl:
export const KENNEY = {
  'interface-sounds': 'https://kenney.nl/assets/interface-sounds',
  'ui-audio': 'https://kenney.nl/assets/ui-audio',
  'casino-audio': 'https://kenney.nl/assets/casino-audio',
  'rpg-audio': 'https://kenney.nl/assets/rpg-audio',
  'impact-sounds': 'https://kenney.nl/assets/impact-sounds',
  'sci-fi-sounds': 'https://kenney.nl/assets/sci-fi-sounds',
  'music-jingles': 'https://kenney.nl/assets/music-jingles',
  'digital-audio': 'https://kenney.nl/assets/digital-audio',
};

// --- procedural building blocks (ffmpeg aevalsrc expressions; t is seconds) ---
const N = '(random(0)*2-1)';
const ev = (expr, d) => `aevalsrc=exprs='${expr}':s=48000:d=${d}`;
/** a plucked note at t0 */
const pluck = (f, t0, dec = 4) =>
  `gte(t,${t0})*exp(-(t-${t0})*${dec})*(sin(2*PI*${f}*(t-${t0}))+0.35*sin(4*PI*${f}*(t-${t0}))*exp(-(t-${t0})*${dec})+0.15*sin(6*PI*${f}*(t-${t0}))*exp(-(t-${t0})*${dec * 2}))`;
/** a struck bell (inharmonic partials) at t0 */
const bell = (f, t0, dec = 3) =>
  `gte(t,${t0})*(exp(-(t-${t0})*${dec})*sin(2*PI*${f}*(t-${t0}))+0.5*exp(-(t-${t0})*${dec * 1.6})*sin(2*PI*${(f * 2.76).toFixed(1)}*(t-${t0}))+0.25*exp(-(t-${t0})*${dec * 2.5})*sin(2*PI*${(f * 5.4).toFixed(1)}*(t-${t0})))`;
/** swells in over `a` seconds then dies away at rate r */
const swell = (a, r) => `if(lt(t,${a}),pow(t/${a},2),exp(-(t-${a})*${r}))`;
/** a sustained chord of sines, gently detuned */
const pad = (fs) => `(${fs.map((f) => `sin(2*PI*${f}*t)+0.4*sin(2*PI*${(f * 1.003).toFixed(2)}*t)`).join('+')})/${fs.length * 1.4}`;

const k = (path, o = {}) => ({ k: path, ...o });
const s = (chain, o = {}) => ({ s: chain, ...o });

/** Cast swells, one per school: a coloured noise bed and a tonal chord that swell into the release. */
const cast = (bed, tone, d = 1.4) => ({ layers: [s(bed(d), { gain: 0.6 }), s(tone(d))], lufs: -15, rev: 0.25, fadeOut: 0.15 });
const CASTS = {
  // bubbling flasks: random-pitched blips over a wet hiss
  alchemy: cast(
    (d) => `${ev(`${swell(1.1, 8)}*${N}`, d)},bandpass=f=900:w=600,tremolo=f=11:d=0.7`,
    (d) => ev(`${swell(1.1, 8)}*0.6*sin(2*PI*(300+500*mod(floor(t*16)*0.618,1))*t)*lt(mod(t*16,1),0.45)+${swell(1.1, 8)}*0.4*${pad([220, 330, 440])}`, d) + ',lowpass=f=3000',
  ),
  // a bright major shimmer
  conjuring: cast(
    (d) => `${ev(`${swell(1.1, 7)}*${N}`, d)},highpass=f=4000,tremolo=f=17:d=0.5`,
    (d) => ev(`${swell(1.1, 7)}*${pad([523.25, 659.25, 783.99, 1046.5])}`, d) + ',chorus=0.6:0.8:40:0.4:0.25:2',
  ),
  // a roaring rush with a low power fifth
  elemental: cast(
    (d) => `${ev(`${swell(1.0, 6)}*${N}`, d)},lowpass=f=700,lowpass=f=900,tremolo=f=6:d=0.5`,
    (d) => ev(`${swell(1.0, 6)}*(${pad([110, 165])}+0.3*sin(2*PI*220*t)*sin(2*PI*330*t))`, d) + ',lowpass=f=1500',
  ),
  // eerie, detuned, wavering
  mentalism: cast(
    (d) => `${ev(`${swell(1.1, 6)}*${N}`, d)},bandpass=f=2500:w=800,aphaser=type=t:speed=0.8`,
    (d) => ev(`${swell(1.1, 6)}*(sin(2*PI*(440*t+3*sin(2*PI*5*t)))+0.8*sin(2*PI*(446*t+3*sin(2*PI*4.3*t)))+0.6*sin(2*PI*(622.25*t+4*sin(2*PI*6*t))))/2.4`, d),
  ),
  // a wobbling, bending growl
  mutation: cast(
    (d) => `${ev(`${swell(1.0, 7)}*${N}`, d)},lowpass=f=1200,flanger=delay=4:depth=6:speed=1.5`,
    (d) => ev(`${swell(1.0, 7)}*(sin(2*PI*(180*t+8*sin(2*PI*6*t)))+0.5*sin(2*PI*(270*t+12*sin(2*PI*6*t)))+0.3*sin(2*PI*(360*t+16*sin(2*PI*6*t))))/1.8`, d) + ',lowpass=f=2500',
  ),
  // pure bells over an open fifth
  thaumaturgy: cast(
    (d) => `${ev(`${swell(1.1, 7)}*${N}`, d)},highpass=f=3000,lowpass=f=9000`,
    (d) => ev(`${swell(1.1, 7)}*0.7*${pad([392, 587.33, 784])}+0.5*${bell(784, 1.05, 3)}+0.4*${bell(1174.66, 1.1, 3)}`, d),
  ),
  // a small sparkle
  cantrip: cast(
    (d) => `${ev(`${swell(0.45, 10)}*${N}`, d)},highpass=f=5000`,
    (d) => ev(`0.6*${bell(1567.98, 0.3, 6)}+0.5*${bell(2093, 0.4, 6)}+${swell(0.45, 10)}*0.3*${pad([1046.5, 1567.98])}`, d),
    0.9,
  ),
};

/**
 * Sheets: `bus` (data/audio/sounds.json), `channels` (1 = mono positional board sounds, 2 = UI and stingers) and
 * the sprites. `lufs` is the loudness target (integrated, or for very short sounds their RMS); `rev` the share of
 * the room reverb; `trim` [start, duration] of the mixed layers; `fadeOut` seconds.
 */
export const SHEETS = {
  'sfx-ui': {
    bus: 'sfx',
    channels: 2,
    sprites: {
      'ui-click-1': { layers: [k('interface-sounds/click_001')], lufs: -18, rev: 0.06 },
      'ui-click-2': { layers: [k('interface-sounds/click_002')], lufs: -18, rev: 0.06 },
      'ui-click-3': { layers: [k('interface-sounds/click_003')], lufs: -18, rev: 0.06 },
      'ui-hover-1': { layers: [k('interface-sounds/tick_001')], lufs: -26, rev: 0.04 },
      'ui-hover-2': { layers: [k('interface-sounds/tick_002')], lufs: -26, rev: 0.04 },
      'ui-open': { layers: [k('interface-sounds/maximize_006'), k('rpg-audio/bookFlip1', { gain: 0.5 })], lufs: -18, rev: 0.1 },
      'ui-close': { layers: [k('interface-sounds/minimize_006'), k('rpg-audio/bookClose', { gain: 0.4 })], lufs: -18, rev: 0.1 },
      'ui-toast': { layers: [s(ev(`0.6*${bell(1318.5, 0, 7)}+0.5*${bell(1975.5, 0.07, 7)}`, 0.7))], lufs: -17, rev: 0.15 },
      'ui-error': { layers: [k('interface-sounds/error_006')], lufs: -16, rev: 0.08 },
      'turn-start': { layers: [s(ev(`0.7*${bell(587.33, 0, 3)}+0.6*${bell(880, 0.12, 3)}+0.5*${bell(1174.66, 0.24, 2.5)}`, 1.8))], lufs: -15, rev: 0.2 },
      'timer-warning-1': { layers: [s(ev(`${pluck(1046.5, 0, 14)}+0.7*${pluck(1046.5, 0.16, 14)}`, 0.5)), k('interface-sounds/tick_004', { gain: 0.5 })], lufs: -16, rev: 0.08 },
      'timer-warning-2': { layers: [s(ev(`${pluck(1244.5, 0, 14)}+0.7*${pluck(1244.5, 0.16, 14)}`, 0.5)), k('interface-sounds/tick_004', { gain: 0.5 })], lufs: -15, rev: 0.08 },
    },
  },
  'sfx-cards': {
    bus: 'sfx',
    channels: 2,
    sprites: {
      'card-draw-1': { layers: [k('casino-audio/card-slide-1')], lufs: -19, rev: 0.08 },
      'card-draw-2': { layers: [k('casino-audio/card-slide-3')], lufs: -19, rev: 0.08 },
      'card-draw-3': { layers: [k('casino-audio/card-slide-5')], lufs: -19, rev: 0.08 },
      'card-play-1': { layers: [k('casino-audio/card-place-1')], lufs: -17, rev: 0.1 },
      'card-play-2': { layers: [k('casino-audio/card-place-3')], lufs: -17, rev: 0.1 },
      'card-discard-1': { layers: [k('casino-audio/card-shove-1')], lufs: -19, rev: 0.08 },
      'card-discard-2': { layers: [k('casino-audio/card-shove-3')], lufs: -19, rev: 0.08 },
      'card-shuffle': { layers: [k('casino-audio/card-shuffle')], lufs: -18, rev: 0.08 },
    },
  },
  'sfx-board': {
    bus: 'sfx',
    channels: 1,
    sprites: {
      'footstep-1': { layers: [k('impact-sounds/footstep_concrete_000', { filter: 'lowpass=f=5000' })], lufs: -22, rev: 0.12 },
      'footstep-2': { layers: [k('impact-sounds/footstep_concrete_001', { filter: 'lowpass=f=5000' })], lufs: -22, rev: 0.12 },
      'footstep-3': { layers: [k('impact-sounds/footstep_concrete_002', { filter: 'lowpass=f=5000' })], lufs: -22, rev: 0.12 },
      'footstep-4': { layers: [k('impact-sounds/footstep_concrete_003', { filter: 'lowpass=f=5000' })], lufs: -22, rev: 0.12 },
      'door-open-1': { layers: [k('rpg-audio/doorOpen_1')], lufs: -16, rev: 0.15 },
      'door-open-2': { layers: [k('rpg-audio/doorOpen_2')], lufs: -16, rev: 0.15 },
      'door-close-1': { layers: [k('rpg-audio/doorClose_1')], lufs: -16, rev: 0.15 },
      'door-close-2': { layers: [k('rpg-audio/doorClose_3')], lufs: -16, rev: 0.15 },
      'wall-thud-1': { layers: [k('impact-sounds/impactMining_001'), s(ev(`exp(-t*12)*sin(2*PI*(70*t-20*t*t))`, 0.5), { gain: 0.8 })], lufs: -13, rev: 0.2 },
      'wall-thud-2': { layers: [k('impact-sounds/impactMining_003'), s(ev(`exp(-t*12)*sin(2*PI*(62*t-18*t*t))`, 0.5), { gain: 0.8 })], lufs: -13, rev: 0.2 },
      'dice-roll-1': { layers: [k('casino-audio/dice-throw-1')], lufs: -17, rev: 0.08 },
      'dice-roll-2': { layers: [k('casino-audio/dice-throw-2')], lufs: -17, rev: 0.08 },
      'dice-roll-3': { layers: [k('casino-audio/dice-throw-3')], lufs: -17, rev: 0.08 },
      'hit-1': { layers: [k('impact-sounds/impactPunch_heavy_000'), s(`${ev(`exp(-t*25)*${N}`, 0.3)},lowpass=f=2500`, { gain: 0.3 })], lufs: -12, rev: 0.12 },
      'hit-2': { layers: [k('impact-sounds/impactPunch_heavy_002'), s(`${ev(`exp(-t*25)*${N}`, 0.3)},lowpass=f=2500`, { gain: 0.3 })], lufs: -12, rev: 0.12 },
      'hit-3': { layers: [k('impact-sounds/impactPunch_heavy_004'), s(`${ev(`exp(-t*25)*${N}`, 0.3)},lowpass=f=2500`, { gain: 0.3 })], lufs: -12, rev: 0.12 },
      heal: {
        layers: [
          s(ev(`0.5*${bell(659.25, 0, 3.5)}+0.5*${bell(830.6, 0.09, 3.5)}+0.5*${bell(987.77, 0.18, 3.5)}+0.5*${bell(1318.5, 0.27, 3)}`, 1.6)),
          s(`${ev(`${swell(0.4, 4)}*${N}`, 1.6)},highpass=f=6000`, { gain: 0.25 }),
        ],
        lufs: -16,
        rev: 0.3,
      },
      death: {
        layers: [
          s(ev(`exp(-t*2.5)*sin(2*PI*(90*t-25*t*t))`, 1.8)),
          s(ev(`0.5*${pluck(293.66, 0, 2.2)}+0.45*${pluck(277.18, 0.25, 2.2)}+0.45*${pluck(261.63, 0.5, 2)}+0.6*${pluck(196, 0.75, 1.6)}`, 2.2), { filter: 'lowpass=f=2500' }),
          k('impact-sounds/impactBell_heavy_001', { gain: 0.5, filter: 'lowpass=f=1800' }),
        ],
        lufs: -13,
        rev: 0.3,
      },
      stun: {
        layers: [k('impact-sounds/impactGeneric_light_002', { gain: 0.6 }), s(ev(`lt(mod(t,0.15),0.11)*exp(-mod(t,0.15)*14)*exp(-t*2.5)*sin(2*PI*(1800*t+40*sin(2*PI*14*t)))`, 0.8))],
        lufs: -15,
        rev: 0.15,
      },
    },
  },
  'sfx-magic': {
    bus: 'sfx',
    channels: 1,
    sprites: {
      ...Object.fromEntries(Object.entries(CASTS).map(([school, r]) => [`cast-${school}`, r])),
      'fire-whoosh': {
        layers: [k('sci-fi-sounds/thrusterFire_000', { trim: [0, 0.6], filter: 'lowpass=f=3500' }), s(`${ev(`${swell(0.35, 9)}*${N}`, 0.6)},bandpass=f=700:w=900`, { gain: 0.5 })],
        lufs: -15,
        rev: 0.12,
        fadeOut: 0.12,
      },
      'fire-loop': { layers: [k('sci-fi-sounds/thrusterFire_002', { trim: [0.2, 1.2], filter: 'lowpass=f=3000' })], lufs: -18, rev: 0, fadeIn: 0.03, fadeOut: 0.03, loop: true },
      'fire-impact': { layers: [k('sci-fi-sounds/explosionCrunch_000', { filter: 'lowpass=f=6000' }), k('sci-fi-sounds/lowFrequency_explosion_000', { gain: 0.7 })], lufs: -11, rev: 0.2 },
      'lightning-whoosh': { layers: [s(`${ev(`gt(random(1),0.93-0.15*t/0.45)*${N}*${swell(0.4, 12)}`, 0.5)},highpass=f=1500`)], lufs: -15, rev: 0.12 },
      'lightning-loop': {
        layers: [s(`${ev(`0.5*(2*mod(110*t,1)-1)*(0.6+0.4*sin(2*PI*7*t))+0.6*gt(random(1),0.96)*${N}`, 1.2)},lowpass=f=5000,highpass=f=90`)],
        lufs: -19,
        rev: 0,
        fadeIn: 0.03,
        fadeOut: 0.03,
        loop: true,
      },
      'lightning-impact': {
        layers: [
          s(`${ev(`exp(-t*30)*${N}`, 0.4)},highpass=f=800`),
          s(`${ev(`exp(-t*2.8)*${N}`, 1.6)},lowpass=f=180,lowpass=f=240`, { gain: 3 }),
          k('sci-fi-sounds/explosionCrunch_002', { gain: 0.5, filter: 'highpass=f=400' }),
        ],
        lufs: -11,
        rev: 0.25,
      },
      'water-whoosh': { layers: [s(`${ev(`${swell(0.3, 8)}*${N}`, 0.55)},lowpass=f=1400,tremolo=f=9:d=0.6`)], lufs: -16, rev: 0.12 },
      'water-loop': {
        layers: [s(`${ev(`${N}`, 1.2)},lowpass=f=900,tremolo=f=7:d=0.5`), s(ev(`0.5*sin(2*PI*(400+500*mod(floor(t*12)*0.618,1))*t)*lt(mod(t*12,1),0.3)*exp(-mod(t*12,1)*12)`, 1.2))],
        lufs: -19,
        rev: 0,
        fadeIn: 0.03,
        fadeOut: 0.03,
        loop: true,
      },
      'water-impact': {
        layers: [s(`${ev(`exp(-t*7)*${N}`, 0.9)},bandpass=f=1300:w=1800`), k('sci-fi-sounds/slime_000', { gain: 0.8 }), k('impact-sounds/impactSoft_heavy_001', { gain: 0.6 })],
        lufs: -12,
        rev: 0.2,
      },
    },
  },
  'sfx-stingers': {
    bus: 'sfx',
    channels: 2,
    sprites: {
      // a rising major fanfare on plucked strings and bells
      win: {
        layers: [
          s(
            ev(
              `0.6*${pluck(523.25, 0, 3)}+0.6*${pluck(659.25, 0.14, 3)}+0.6*${pluck(783.99, 0.28, 3)}+0.7*(${pluck(1046.5, 0.42, 1.3)}+${pluck(783.99, 0.42, 1.3)}+${pluck(659.25, 0.42, 1.3)})/2+0.5*${bell(2093, 0.42, 1.8)}`,
              3.0,
            ),
          ),
          s(ev(`gte(t,0.42)*exp(-(t-0.42)*1.2)*${pad([261.63, 392, 523.25])}`, 3.0), { gain: 0.5 }),
        ],
        lufs: -14,
        rev: 0.3,
      },
      // a falling minor phrase that settles low
      lose: {
        layers: [
          s(ev(`0.6*${pluck(440, 0, 2.5)}+0.6*${pluck(392, 0.3, 2.5)}+0.6*${pluck(349.23, 0.6, 2.5)}+0.7*(${pluck(220, 0.9, 1.1)}+${pluck(261.63, 0.9, 1.1)}+${pluck(329.63, 0.9, 1.1)})/2`, 3.2)),
          s(ev(`gte(t,0.9)*exp(-(t-0.9)*1.2)*${pad([110, 164.81])}`, 3.2), { gain: 0.6 }),
        ],
        lufs: -15,
        rev: 0.3,
      },
    },
  },
};

// Music prompts (wiz-war-nzy.3): every candidate is generated with MusicGen (tools/music-gen.mjs) on the art PC.
// Gameplay loops come in matched pairs: a calm base and a tension layer with the same key and tempo in the prompt,
// cut to the same loop length so they play in sync (adaptive intensity crossfades between them).
//
//   node tools/audio/music-batch.mjs [id ...]   generate the missing candidates, one job at a time
//
// Results: audio/raw/music/<id>-<seed>.flac on the share. Picks and processing: tools/audio/music-process.mjs.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const MODEL = 'facebook/musicgen-stereo-medium';
export const LICENCE = 'CC-BY-NC 4.0: generated with MusicGen (facebook/musicgen-stereo-medium, Meta)';
export const SEEDS = [101, 202, 303];
export const SETTINGS = { guidance: 3, temperature: 1, topK: 250 };

const TONE = 'whimsical storybook fantasy, cute chibi wizards, warm painterly, orchestral, high quality';

/** kind: loop (crossfaded loop), stinger (one-shot). bpm/bars set the beat-aligned loop length. */
export const TRACKS = {
  menu: {
    kind: 'loop',
    duration: 75,
    bpm: 96,
    prompt: `${TONE}, main menu theme, playful heroic melody on flute and pizzicato strings, glockenspiel, harp, light percussion, D major, 96 bpm, loopable`,
  },
  lobby: { kind: 'loop', duration: 40, bpm: 80, prompt: `${TONE}, calm cozy tavern waiting music, soft lute and harp, gentle woodwinds, relaxed, G major, 80 bpm, loopable` },
  'game-1': {
    kind: 'loop',
    duration: 30,
    bpm: 100,
    layer: 'game-1-tension',
    prompt: `${TONE}, gameplay loop, sneaky curious exploration of a wizard dungeon, pizzicato strings, bassoon, light marimba, A minor, 100 bpm, loopable`,
  },
  'game-1-tension': {
    kind: 'loop',
    duration: 30,
    bpm: 100,
    base: 'game-1',
    prompt: `${TONE}, gameplay loop, tense magical duel, driving staccato strings, timpani and frame drums, urgent but playful, A minor, 100 bpm, loopable`,
  },
  'game-2': {
    kind: 'loop',
    duration: 30,
    bpm: 90,
    layer: 'game-2-tension',
    prompt: `${TONE}, gameplay loop, mischievous wizard mischief, clarinet and celesta, plucked harp, bouncy, E minor, 90 bpm, loopable`,
  },
  'game-2-tension': {
    kind: 'loop',
    duration: 30,
    bpm: 90,
    base: 'game-2',
    prompt: `${TONE}, gameplay loop, tense chase, rapid strings ostinato, brass stabs, toms, exciting but playful, E minor, 90 bpm, loopable`,
  },
  'game-3': {
    kind: 'loop',
    duration: 30,
    bpm: 110,
    layer: 'game-3-tension',
    prompt: `${TONE}, gameplay loop, bright adventurous treasure hunt, fiddle and tin whistle, light hand percussion, C major, 110 bpm, loopable`,
  },
  'game-3-tension': {
    kind: 'loop',
    duration: 30,
    bpm: 110,
    base: 'game-3',
    prompt: `${TONE}, gameplay loop, frantic battle, fast fiddle, heavy drums, low brass, high energy but playful, C major, 110 bpm, loopable`,
  },
  tutorial: { kind: 'loop', duration: 30, bpm: 88, prompt: `${TONE}, light friendly tutorial music, gentle music box, ukulele and soft flute, cheerful and simple, F major, 88 bpm, loopable` },
  victory: { kind: 'stinger', duration: 8, prompt: `${TONE}, short triumphant victory fanfare, brass and strings, glockenspiel sparkle, joyful ending, C major` },
  defeat: { kind: 'stinger', duration: 8, prompt: `${TONE}, short sad defeat jingle, descending woodwinds, soft strings, gentle and comic, ending, C minor` },
};

export const RAW = '/Volumes/Shared_Drive/wiz-war-art/audio/raw/music';
export const rawFile = (id, seed) => join(RAW, `${id}-${seed}.flac`);

if (import.meta.url === `file://${process.argv[1]}`) {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TRACKS);
  const root = new URL('../..', import.meta.url).pathname;
  for (const id of ids)
    for (const seed of SEEDS) {
      if (existsSync(rawFile(id, seed))) continue;
      const t = TRACKS[id];
      for (let attempt = 0; ; attempt++) {
        const r = spawnSync('node', ['tools/music-gen.mjs', 'run', '--prompt', t.prompt, '--duration', String(t.duration), '--seed', String(seed), '--name', id, '--keep-loaded', '--force-reload'], { cwd: root, stdio: 'inherit' });
        if (r.status === 0) break;
        if (attempt >= 20) process.exit(1);
        spawnSync('sleep', ['30']); // queue busy or a transient error: wait and retry
      }
      spawnSync('sleep', ['10']); // let the GPU settle between jobs
    }
}

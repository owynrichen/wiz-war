// Seeded synthetic golden fixtures, one per release tag (docs/architecture/change-safety.md G7). For every
// release/* tag without one yet (newest first, at most --max), runs that release's image with
// tools/golden/synth-in-image.mjs, which plays a seeded match (and a custom-pack match where the release has packs, and a Malefic Curses match where it has expansions)
// with the release's own engine; the save and replay become fixtures in packages/server/test/fixtures/golden/,
// and today's engine must reach the same outcome the release did. Runs in the nightly CI lane.
//   npx tsx tools/golden-synth.ts [--max 3] [--tag release/0.1.0-622.7631c24] [--result <file> --tag <tag>]
// --result skips docker and imports a result file the in-image script already wrote.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReplayRecord } from '@wizwar/engine';
import type { StoredMatch } from '../packages/server/src/store.js';
import { addMatch, Anonymiser, readIndex, upsert, writeIndex } from './golden/lib.js';

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const IMAGE = process.env.GOLDEN_IMAGE ?? 'ghcr.io/owynrichen/wiz-war';
const script = fileURLToPath(new URL('./golden/synth-in-image.mjs', import.meta.url));
const index = readIndex();
const done = new Set(index.filter((e) => e.source === 'synthetic').map((e) => e.release));

const tags = arg('tag')
  ? [arg('tag')!]
  : execFileSync('git', ['tag', '-l', 'release/*', '--sort=-v:refname'], { encoding: 'utf8' })
      .split('\n')
      .filter((t) => t && !done.has(t))
      .slice(0, Number(arg('max') ?? '3'));

interface Result {
  appVersion: string;
  matches: { custom: boolean; expansion?: boolean; rec: StoredMatch; replay: ReplayRecord; release: { actions: number; winner: string | null; digest: string } }[];
}

let drift = 0;
for (const tag of tags) {
  let file = arg('result');
  if (!file) {
    const out = mkdtempSync(join(tmpdir(), 'wizwar-golden-synth-'));
    chmodSync(out, 0o777); // the image runs as `node`
    const image = `${IMAGE}:${tag.replace(/^release\//, '')}`;
    console.log(`playing ${image}`);
    execFileSync(
      'docker',
      ['run', '--rm', '-v', `${script}:/app/golden-synth.mjs:ro`, '-v', `${out}:/out`, image, 'node_modules/.bin/tsx', '/app/golden-synth.mjs', `golden-${tag}`, '/out/golden.json'],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
    file = join(out, 'golden.json');
  }
  const res = JSON.parse(readFileSync(file, 'utf8')) as Result;
  const anon = new Anonymiser();
  for (const m of res.matches) {
    // the record must say which release played it, whatever APP_VERSION the image carried
    const rec = { ...anon.match(m.rec), appVersion: tag.replace(/^release\//, '').replace('-', '+') };
    const e = addMatch(rec, 'synthetic', { releaseResult: m.release });
    if (e.actions !== m.release.actions || e.winner !== m.release.winner) {
      drift++;
      console.error(
        `DRIFT ${tag}${m.custom ? ' (custom pack)' : m.expansion ? ' (Malefic Curses)' : ''}: the release reached ${JSON.stringify(m.release)}, today's engine ${e.actions} actions, winner ${e.winner}`,
      );
    }
    upsert(index, e);
  }
}
writeIndex(index);
if (drift) process.exit(1);

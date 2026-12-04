#!/usr/bin/env node
// Runs the painted-2 jobs (stage.py's jobs.json) one at a time: waits for an idle ComfyUI queue before each.
//   node specs/007-ui-redesign/painted-2/run.mjs <stagingDir> <rawOutDir> [name...]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [stage, out, ...only] = process.argv.slice(2);
const url = (await import('../../../tools/artpc.mjs')).COMFY_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const j of JSON.parse(readFileSync(join(stage, 'jobs.json'), 'utf8'))) {
  if (only.length && !only.includes(j.name)) continue;
  if (existsSync(join(out, `${j.name}-7.png`))) continue;
  for (;;) {
    const q = await (await fetch(`${url}/queue`)).json();
    if (!q.queue_running.length && !q.queue_pending.length) break;
    await sleep(30000);
  }
  const pf = join(stage, `${j.name}.txt`);
  writeFileSync(pf, j.prompt);
  console.log(new Date().toISOString(), j.name);
  execFileSync('node', ['tools/comfy.mjs', 'run', 'card-repaint', '--image', join(stage, `${j.name}.png`),
    '--prompt-file', pf, '--seed', '7', '--out', out, '--name', j.name], { stdio: 'inherit' });
  await sleep(5000);
}

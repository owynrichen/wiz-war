#!/usr/bin/env node
// Runs painted-UI jobs one at a time on the art PC: waits until ComfyUI's queue is idle, then runs one
// card-repaint job via tools/comfy.mjs and pauses between jobs (Blender may share the GPU).
//   node specs/007-ui-redesign/painted/run.mjs <prompts.json> <group> <stagingDir> <outDir> [name...]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [file, group, stageDir, outDir, ...only] = process.argv.slice(2);
const P = JSON.parse(readFileSync(file, 'utf8'));
const url = (await import('../../../tools/artpc.mjs')).COMFY_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [name, text] of Object.entries(P[group])) {
  if (only.length && !only.includes(name)) continue;
  if (existsSync(join(outDir, `${name}-7.png`))) continue;
  for (;;) {
    const q = await (await fetch(`${url}/queue`)).json();
    if (!q.queue_running.length && !q.queue_pending.length) break;
    console.log('queue busy, waiting');
    await sleep(30000);
  }
  const pf = `/private/var/folders/sm/6395bsm1247byfyxkc2lpwn80000gn/T/opencode/prompt-${name}.txt`;
  writeFileSync(pf, `${P[group === 'concepts' ? 'style' : 'pieceStyle']} ${text}`);
  console.log(new Date().toISOString(), name);
  execFileSync('node', ['tools/comfy.mjs', 'run', 'card-repaint', '--image', join(stageDir, `${name}.png`),
    '--prompt-file', pf, '--seed', '7', '--out', outDir, '--name', name], { stdio: 'inherit' });
  await sleep(10000);
}

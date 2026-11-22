// Reports art status from data/art/manifest.json.
// Usage: npx tsx tools/art-check.ts [--production]
// With --production it exits non-zero if any scanned or unapproved art remains (public release gate).
import { ART_MANIFEST, artReleaseProblems } from '../packages/engine/src/art.js';

const production = process.argv.includes('--production');
const tally = new Map<string, number>();
for (const e of ART_MANIFEST.entries) {
  // tokens drawn from a model share its status (wiz-war-8ew.31); count them on their own line
  const k = e.kind === 'token' && e.from ? 'token/from-model' : `${e.kind}/${e.source}/${e.status}`;
  tally.set(k, (tally.get(k) ?? 0) + 1);
}
console.log('Art manifest status (kind/source/status: count)');
for (const [k, n] of [...tally].sort()) console.log(`  ${k}: ${n}`);
const problems = artReleaseProblems();
console.log(`${problems.length} item(s) not ready for public release.`);
if (production && problems.length) {
  for (const p of problems.slice(0, 20)) console.error(`  - ${p}`);
  if (problems.length > 20) console.error(`  … and ${problems.length - 20} more`);
  process.exit(1);
}

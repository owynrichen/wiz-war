// Fails when a module's Stryker mutation score is under its floor (tools/mutation-floors.json).
// A module that is not in the report is skipped (each set of mutation.yml reports its own). Usage: node tools/mutation-floor.mjs [reports/mutation/mutation.json]
import { readFileSync } from 'node:fs';

const report = JSON.parse(readFileSync(process.argv[2] ?? 'reports/mutation/mutation.json', 'utf8'));
const floors = JSON.parse(readFileSync(new URL('./mutation-floors.json', import.meta.url), 'utf8'));
let bad = 0;
for (const [file, floor] of Object.entries(floors)) {
  const entry = Object.entries(report.files).find(([f]) => f.endsWith(file));
  if (!entry) continue; // another set's module (mutation.yml runs the sets as separate jobs)
  const ms = entry[1].mutants;
  const killed = ms.filter((m) => m.status === 'Killed' || m.status === 'Timeout').length;
  const valid = ms.filter((m) => !['Ignored', 'CompileError', 'RuntimeError'].includes(m.status)).length;
  const score = valid ? (killed / valid) * 100 : 100;
  const ok = score >= floor;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file}: ${score.toFixed(1)}% (floor ${floor}%, ${killed}/${valid} killed)`);
  if (!ok) bad++;
}
for (const f of Object.keys(report.files)) if (!(f in floors) && !Object.keys(floors).some((k) => f.endsWith(k))) console.log(`note: ${f} has no floor yet`);
process.exit(bad ? 1 : 0);

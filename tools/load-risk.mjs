// Is a promote "risky" enough for the staging load test (wiz-war-czh.18, docs/architecture/change-safety.md G18)?
// Risky: the commits since the live release touch the server, the match host, the protocol, the engine, the AI, the
// dependencies or the image/deploy base. Prints `risky=true|false` and `reasons=...` (GITHUB_OUTPUT lines).
//   node tools/load-risk.mjs <live sha> <new sha>
import { execFileSync } from 'node:child_process';

export const RISKY = [
  ['server', /^packages\/server\/src\//],
  ['match host', /^packages\/host\/src\//],
  ['protocol', /^packages\/engine\/src\/protocol\.ts$/],
  ['engine', /^packages\/engine\/src\//],
  ['AI', /^packages\/ai\/src\//],
  ['dependencies', /^(package-lock\.json|packages\/[^/]+\/package\.json)$/],
  ['image or deploy base', /^(Dockerfile|deploy\/k8s\/base\/)/],
];

export function risk(files) {
  const reasons = [...new Set(files.flatMap((f) => RISKY.filter(([, re]) => re.test(f)).map(([name]) => name)))];
  return { risky: reasons.length > 0, reasons };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [from, to] = process.argv.slice(2);
  let files = null;
  try {
    if (from && to)
      files = execFileSync('git', ['diff', '--name-only', `${from}..${to}`], { encoding: 'utf8' })
        .split('\n')
        .filter(Boolean);
  } catch {
    files = null;
  }
  // an unknown range counts as risky
  const r = files ? risk(files) : { risky: true, reasons: ['unknown commit range'] };
  console.log(`risky=${r.risky}`);
  console.log(`reasons=${r.reasons.join(', ')}`);
}

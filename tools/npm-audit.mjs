// npm audit summary (wiz-war-f03y): runtime (--omit=dev) and full audits into the CI job summary. High advisories
// warn; a critical runtime advisory fails unless tools/audit-exceptions.json lists it with a reason and an unexpired
// expiry (at most 90 days out). The container image is scanned separately by Trivy (ci.yml docker job, czh.14).
// Usage: node tools/npm-audit.mjs   (docs/architecture/ci.md#npm-audit)
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { normalize } from 'node:path';
import { pathToFileURL } from 'node:url';

const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'];

/** advisories in an `npm audit --json` report: { id (GHSA or advisory URL), pkg, severity, title } */
export function advisories(report) {
  const out = new Map();
  for (const [pkg, v] of Object.entries(report?.vulnerabilities ?? {}))
    for (const via of v.via ?? [])
      if (typeof via === 'object') {
        const id = via.url?.split('/').pop() || String(via.source);
        out.set(`${id}:${pkg}`, { id, pkg, severity: via.severity, title: via.title });
      }
  return [...out.values()];
}

/** exceptions: [{ id, reason, expires: 'YYYY-MM-DD' }]; returns the problems with the list itself */
export function checkExceptions(exceptions, now = Date.now()) {
  const bad = [];
  for (const e of exceptions) {
    if (!e.id || !e.reason?.trim()) bad.push(`${e.id ?? '?'}: needs an id and a reason`);
    const at = Date.parse(e.expires ?? '');
    if (!Number.isFinite(at)) bad.push(`${e.id}: needs an expires date`);
    else if (at - now > 90 * 864e5) bad.push(`${e.id}: expires more than 90 days out`);
  }
  return bad;
}

/** { errors, warnings } for a runtime and a full report */
export function evaluate(runtime, full, exceptions, now = Date.now()) {
  const live = new Set(exceptions.filter((e) => Date.parse(e.expires) >= now).map((e) => e.id));
  const errors = [],
    warnings = [];
  for (const a of advisories(runtime))
    if (a.severity === 'critical' && !live.has(a.id)) errors.push(`critical runtime advisory ${a.id} in ${a.pkg}: ${a.title}`);
    else if (a.severity === 'critical') warnings.push(`critical runtime advisory ${a.id} in ${a.pkg} (excepted)`);
  for (const a of advisories(full))
    if (a.severity === 'high' || (a.severity === 'critical' && !advisories(runtime).some((r) => r.id === a.id))) warnings.push(`${a.severity} advisory ${a.id} in ${a.pkg}: ${a.title}`);
  return { errors, warnings: [...new Set(warnings)] };
}

const counts = (r) => SEVERITIES.map((s) => r?.metadata?.vulnerabilities?.[s] ?? 0);

function audit(args) {
  try {
    return JSON.parse(execFileSync('npm', ['audit', '--json', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }));
  } catch (e) {
    // npm audit exits non-zero when it finds anything; its JSON is still on stdout
    if (e.stdout) return JSON.parse(e.stdout);
    throw e;
  }
}

if (import.meta.url === pathToFileURL(normalize(process.argv[1] ?? '')).href) {
  const exceptions = JSON.parse(readFileSync(new URL('./audit-exceptions.json', import.meta.url), 'utf8'));
  const runtime = audit(['--omit=dev']);
  const full = audit([]);
  const { errors, warnings } = evaluate(runtime, full, exceptions);
  errors.push(...checkExceptions(exceptions));
  const md = [
    '### npm audit',
    '',
    `| scope | ${SEVERITIES.join(' | ')} |`,
    `|---|${SEVERITIES.map(() => '---').join('|')}|`,
    `| runtime (--omit=dev) | ${counts(runtime).join(' | ')} |`,
    `| all (with dev) | ${counts(full).join(' | ')} |`,
    '',
    ...errors.map((e) => `- ✗ ${e}`),
    ...warnings.map((w) => `- ⚠ ${w}`),
    '',
    'The container image is scanned by Trivy in the `docker` job (OS packages and the runtime `node_modules`).',
    '',
  ].join('\n');
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  for (const w of warnings) console.log(`::warning::npm audit: ${w}`);
  for (const e of errors) console.log(`::error::npm audit: ${e}`);
  process.exit(errors.length ? 1 : 0);
}

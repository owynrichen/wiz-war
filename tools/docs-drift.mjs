// Docs drift (wiz-war-czh.20, change-safety.md G20): checks the claims the architecture docs make about CI, deploy
// and budgets against the files that implement them, reading every number and name from the source of truth (never
// hard-coded here). Builtins only, so the `plan` job runs it before `npm ci`. Usage: node tools/docs-drift.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SHARDS } from './ci-plan.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const lines = (p) => read(p).split('\n');
const walk = (dir, ext) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name), ext) : d.name.endsWith(ext) ? [join(dir, d.name)] : []));
const ticks = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const KB = 1024;
/** "1.5 MB" / "256 KB" in bytes */
const size = (s) => {
  const m = /([\d.]+)\s*(KB|MB)/.exec(s);
  return m ? Number(m[1]) * (m[2] === 'MB' ? 1024 * KB : KB) : NaN;
};
const fmt = (b) => (b >= 1024 * KB ? `${b / 1024 / KB} MB` : `${b / KB} KB`);
/** `{ a, b }`-style brace expansion, as the alert runbook writes alert families */
const expand = (s) => {
  const m = /\{([^{}]+)\}/.exec(s);
  return m ? m[1].split(',').flatMap((alt) => expand(s.slice(0, m.index) + alt + s.slice(m.index + m[0].length))) : [s];
};
/** The rows of the markdown table whose header row contains `header`, with their line numbers. */
function table(path, header) {
  const ls = lines(path);
  const start = ls.findIndex((l) => l.startsWith('|') && l.includes(header));
  if (start < 0) return null;
  const rows = [];
  for (let i = start + 2; i < ls.length && ls[i].startsWith('|'); i++)
    rows.push({
      line: i + 1,
      cells: ls[i]
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim()),
    });
  return rows;
}
/** The line (1-based) of `path` that matches `re`, or 0. */
const lineOf = (path, re) => lines(path).findIndex((l) => re.test(l)) + 1;

export function checks() {
  const problems = [];
  const bad = (doc, line, msg) => problems.push(`${doc}${line ? `:${line}` : ''}: ${msg}`);

  // --- CI jobs: the Jobs table in ci.md lists exactly ci.yml's jobs ---------------------------------------------------
  const CI = 'docs/architecture/ci.md';
  const jobsOf = (wf) =>
    [
      ...read(wf)
        .split(/^jobs:$/m)[1]
        .matchAll(/^ {2}([a-z0-9-]+):$/gm),
    ].map((m) => m[1]);
  const ciJobs = jobsOf('.github/workflows/ci.yml');
  const jobRows = table(CI, '| Job |') ?? [];
  const documented = new Map(jobRows.map((r) => [ticks(r.cells[0])[0], r.line]));
  for (const [job, line] of documented) if (!ciJobs.includes(job)) bad(CI, line, `job \`${job}\` is not a job in .github/workflows/ci.yml`);
  // ci-ok is described under Landing changes, not the table
  for (const job of ciJobs) if (!documented.has(job) && job !== 'ci-ok') bad(CI, lineOf(CI, /^\| Job \|/), `.github/workflows/ci.yml job \`${job}\` is missing from the Jobs table`);

  // --- e2e shards: the Lanes table lists exactly tools/ci-plan.mjs SHARDS, lane and suites -------------------------
  const laneName = { pr: 'PR', main: 'main', slow: 'slow' };
  const shardRows = table(CI, '| Shard |') ?? [];
  if (!shardRows.length) bad(CI, 0, 'no `| Shard | Lane | Browser | Suites |` table');
  const seen = new Set();
  for (const { line, cells } of shardRows) {
    const [name] = ticks(cells[0]);
    const s = SHARDS[name];
    seen.add(name);
    if (!s) {
      bad(CI, line, `shard \`${name}\` is not in tools/ci-plan.mjs SHARDS`);
      continue;
    }
    if (cells[1] !== laneName[s.lane]) bad(CI, line, `shard \`${name}\` lane "${cells[1]}", tools/ci-plan.mjs says "${laneName[s.lane]}"`);
    if (cells[2] !== (s.browser ?? 'chromium')) bad(CI, line, `shard \`${name}\` browser "${cells[2]}", tools/ci-plan.mjs says "${s.browser ?? 'chromium'}"`);
    const docSuites = ticks(cells[3]);
    const extra = docSuites.filter((x) => !s.suites.includes(x));
    const missing = s.suites.filter((x) => !docSuites.includes(x));
    if (extra.length || missing.length) bad(CI, line, `shard \`${name}\` suites differ from tools/ci-plan.mjs (doc only: ${extra.join(', ') || '-'}; code only: ${missing.join(', ') || '-'})`);
  }
  for (const name of Object.keys(SHARDS)) if (!seen.has(name)) bad(CI, lineOf(CI, /^\| Shard \|/), `tools/ci-plan.mjs shard \`${name}\` is missing from the shard table`);

  // --- e2e suites: the local-runs list names exactly tools/e2e-all.mjs SUITES --------------------------------------
  const e2eSrc = read('tools/e2e-all.mjs');
  const suitesBody = e2eSrc.slice(e2eSrc.indexOf('const SUITES = {'), e2eSrc.indexOf('\n};', e2eSrc.indexOf('const SUITES = {')));
  const suites = [...suitesBody.matchAll(/^ {2}([A-Za-z0-9]+):/gm)].map((m) => m[1]);
  const suitesLine = lineOf(CI, /^Suites \(`tools\/e2e-all\.mjs` `SUITES`\):/);
  if (!suitesLine) bad(CI, 0, 'no "Suites (`tools/e2e-all.mjs` `SUITES`):" list');
  else {
    const ls = lines(CI);
    let para = '';
    for (let i = suitesLine - 1; i < ls.length && ls[i].trim(); i++) para += ` ${ls[i]}`;
    const listed = ticks(para.slice(para.indexOf(':') + 1, para.indexOf('.', para.indexOf(':'))));
    for (const x of listed) if (!suites.includes(x)) bad(CI, suitesLine, `suite \`${x}\` is not in tools/e2e-all.mjs SUITES`);
    for (const x of suites) if (!listed.includes(x)) bad(CI, suitesLine, `tools/e2e-all.mjs suite \`${x}\` is missing from the suites list`);
  }
  const localLine = lineOf(CI, /^Suites in no shard/);
  if (localLine) {
    const ls = lines(CI);
    let para = '';
    for (let i = localLine - 1; i < ls.length && ls[i].trim(); i++) para += ` ${ls[i]}`;
    const listed = ticks(para.replace(/\([^)]*\)/g, ''));
    const inShards = new Set(Object.values(SHARDS).flatMap((s) => s.suites));
    for (const x of listed) if (inShards.has(x)) bad(CI, localLine, `suite \`${x}\` is listed as local only but tools/ci-plan.mjs runs it in a shard`);
    for (const x of suites) if (!inShards.has(x) && !listed.includes(x)) bad(CI, localLine, `suite \`${x}\` is in no shard of tools/ci-plan.mjs and missing from the local-only list`);
  } else bad(CI, 0, 'no "Suites in no shard" list');
  for (const [name, s] of Object.entries(SHARDS)) for (const x of s.suites) if (!suites.includes(x)) problems.push(`tools/ci-plan.mjs: shard ${name} runs unknown suite ${x}`);

  // --- bundle budgets: overview.md's table matches tools/check-bundle.mjs --------------------------------------------
  const OV = 'docs/architecture/overview.md';
  const bundle = Object.fromEntries([...read('tools/check-bundle.mjs').matchAll(/\{ name: '([^']+)',[^\n]*?max: ([\d.]+) \* KB \}/g)].map((m) => [m[1], Number(m[2]) * KB]));
  const budgetRows = table(OV, '| Budget (`check-bundle.mjs`) |') ?? [];
  if (!budgetRows.length) bad(OV, 0, 'no "| Budget (`check-bundle.mjs`) | Gzipped |" table');
  const inTable = new Set();
  for (const { line, cells } of budgetRows) {
    const name = cells[0].replace(/^`|`$/g, '');
    inTable.add(name);
    if (!(name in bundle)) bad(OV, line, `budget "${name}" is not in tools/check-bundle.mjs`);
    else if (size(cells[1]) !== bundle[name]) bad(OV, line, `budget "${name}" is ${cells[1]}, tools/check-bundle.mjs says ${fmt(bundle[name])}`);
  }
  for (const name of Object.keys(bundle)) if (!inTable.has(name)) bad(OV, lineOf(OV, /^\| Budget \(`check-bundle/), `tools/check-bundle.mjs budget "${name}" is missing from the table`);

  // --- model and audio budgets: named numbers in the prose match the BUDGET constants --------------------------------
  /** "3 * 1024 * KB" in bytes */
  const product = (expr) => expr.split('*').reduce((p, x) => p * (x.trim() === 'KB' ? KB : Number(x)), 1);
  const consts = (path, names) => {
    const src = read(path);
    const out = {};
    const body = /const BUDGET = \{([\s\S]*?)\};/.exec(src)[1];
    for (const m of body.matchAll(/'?([\w-]+)'?: ([\d.* ]+KB)/g)) out[m[1]] = product(m[2]);
    for (const n of names) out[n] = product(new RegExp(`const ${n} = ([\\d.* ]+KB);`).exec(src)[1]);
    return out;
  };
  const models = consts('tools/check-models.mjs', ['TOTAL', 'FX_TOTAL']);
  const audio = consts('tools/check-audio.mjs', ['TOTAL']);
  /** [doc, regex capturing a size, source, keys that size claims] */
  const claims = [
    ['docs/architecture/asset-pipeline.md', /wizards and table ([\d.]+ [KM]B)/, 'tools/check-models.mjs', models, ['wizard', 'table']],
    ['docs/architecture/asset-pipeline.md', /artifacts ([\d.]+ [KM]B)/, 'tools/check-models.mjs', models, ['artifacts']],
    ['docs/architecture/asset-pipeline.md', /walls, doors, items ([\d.]+ [KM]B)/, 'tools/check-models.mjs', models, ['wall', 'door', 'item']],
    ['docs/architecture/asset-pipeline.md', /creatures ([\d.]+ [KM]B)/, 'tools/check-models.mjs', models, ['creature']],
    ['docs/architecture/asset-pipeline.md', /default ([\d.]+ [KM]B); [\d.]+ [KM]B total/, 'tools/check-models.mjs', models, ['default']],
    ['docs/architecture/asset-pipeline.md', /([\d.]+ [KM]B) total\)/, 'tools/check-models.mjs', models, ['TOTAL']],
    ['docs/architecture/asset-pipeline.md', /`guide_bake\.py`, ([\d.]+ [KM]B)\)/, 'tools/check-models.mjs', models, ['guide']],
    ['docs/3d-style-guide.md', /all effect assets together under ([\d.]+ [KM]B)/, 'tools/check-models.mjs', models, ['FX_TOTAL']],
    ['docs/architecture/asset-pipeline.md', /([\d.]+ [KM]B) a sheet/, 'tools/check-audio.mjs', audio, ['sheet']],
    ['docs/architecture/asset-pipeline.md', /([\d.]+ [KM]B) a track/, 'tools/check-audio.mjs', audio, ['music']],
    ['docs/architecture/asset-pipeline.md', /a track, ([\d.]+ [KM]B) in total/, 'tools/check-audio.mjs', audio, ['TOTAL']],
    ['docs/architecture/audio.md', /([\d.]+ [KM]B) per sheet/, 'tools/check-audio.mjs', audio, ['sheet']],
    ['docs/architecture/audio.md', /([\d.]+ [KM]B) per track/, 'tools/check-audio.mjs', audio, ['music']],
    ['docs/architecture/audio.md', /per track, ([\d.]+ [KM]B) total/, 'tools/check-audio.mjs', audio, ['TOTAL']],
  ];
  for (const [doc, re, src, vals, keys] of claims) {
    const line = lineOf(doc, re);
    if (!line) {
      bad(doc, 0, `the budget claim ${re} is gone: update tools/docs-drift.mjs if the wording changed`);
      continue;
    }
    const claimed = size(re.exec(lines(doc)[line - 1])[1]);
    for (const k of keys) if (vals[k] !== claimed) bad(doc, line, `${k} budget ${fmt(claimed)}, ${src} says ${vals[k] === undefined ? 'no such budget' : fmt(vals[k])}`);
  }

  // --- alerts: the runbook names exactly the PrometheusRules' alerts -------------------------------------------------
  const AL = 'docs/runbooks/alerts.md';
  const rules = walk('deploy/k8s', '.yaml').flatMap((f) => [...read(f).matchAll(/^\s*- alert: (\w+)/gm)].map((m) => ({ name: m[1], file: f })));
  const ruleNames = new Set(rules.map((r) => r.name));
  const alertLines = lines(AL);
  const runbookNames = new Map();
  alertLines.forEach((l, i) => {
    const words = [...ticks(l), ...(/^## (\S+)$/.exec(l) ?? []).slice(1)];
    for (const w of words) for (const n of expand(w)) if (/^(Wizwar|Certificate|Argo|Longhorn)[A-Z]\w+$/.test(n) && !runbookNames.has(n)) runbookNames.set(n, i + 1);
  });
  for (const [n, line] of runbookNames) if (!ruleNames.has(n) && !/^## /.test(alertLines[line - 1])) bad(AL, line, `alert \`${n}\` is not defined in any PrometheusRule under deploy/k8s`);
  for (const [n, line] of runbookNames) if (!ruleNames.has(n) && /^## /.test(alertLines[line - 1]) && !n.endsWith('Burn')) bad(AL, line, `section ${n} names no PrometheusRule alert`);
  for (const r of rules) if (!runbookNames.has(r.name)) bad(AL, 0, `${r.file} alert ${r.name} has no runbook entry`);

  // --- secrets: secrets.md's key table and inventory match secret.example.yaml, secret-expiry.json and workflows -----
  const SE = 'docs/architecture/secrets.md';
  const examples = walk('deploy/k8s', 'secret.example.yaml');
  const keyRows = table(SE, '| File | Kubernetes Secret') ?? [];
  let file = '';
  const docSecrets = keyRows.map(({ line, cells }) => {
    if (cells[0]) file = ticks(cells[0])[0];
    const [name, ns] = [ticks(cells[1])[0], /\(`([^`]+)`\)/.exec(cells[1])?.[1]];
    return { line, file, name, ns, keys: ticks(cells[2]) };
  });
  for (const ex of examples) {
    const enc = ex.replace('secret.example.yaml', 'secret.enc.yaml');
    for (const doc of read(ex).split(/^---$/m)) {
      const name = /^ {2}name: (\S+)/m.exec(doc)?.[1];
      const ns = /^ {2}namespace: (\S+)/m.exec(doc)?.[1];
      if (!name) continue;
      const keys = [...(doc.split(/^stringData:$/m)[1] ?? '').matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
      const row = docSecrets.find((d) => d.file === enc && d.name === name && d.ns === ns);
      if (!row) {
        bad(SE, lineOf(SE, /^\| File \| Kubernetes Secret/), `${ex} Secret ${name} (${ns}) is missing from the key table`);
        continue;
      }
      const extra = row.keys.filter((k) => /^[A-Z][A-Z0-9_]+$/.test(k) && !keys.includes(k));
      const missing = keys.filter((k) => !row.keys.includes(k));
      if (extra.length || missing.length) bad(SE, row.line, `${name} (${ns}) keys differ from ${ex} (doc only: ${extra.join(', ') || '-'}; file only: ${missing.join(', ') || '-'})`);
    }
  }
  const inventory = table(SE, '| Secret | Lives in |') ?? [];
  const inventoried = inventory.flatMap((r) => ticks(r.cells[0]).flatMap((t) => (t.startsWith('_') ? [] : [t])));
  const invLine = lineOf(SE, /^\| Secret \| Lives in \|/);
  const exampleKeys = examples.flatMap((ex) => [...read(ex).matchAll(/^ {2}([A-Z][A-Z0-9_]+):/gm)].map((m) => [m[1], ex]));
  for (const [k, ex] of exampleKeys) if (!inventoried.includes(k) && !inventory.some((r) => r.cells[1].includes(`\`${k}\``))) bad(SE, invLine, `${ex} key ${k} is missing from the inventory`);
  for (const s of JSON.parse(read('deploy/secret-expiry.json')).secrets)
    if (!inventoried.includes(s.name)) bad(SE, invLine, `deploy/secret-expiry.json secret ${s.name} is missing from the inventory`);
  for (const wf of walk('.github/workflows', '.yml'))
    for (const m of read(wf).matchAll(/secrets\.([A-Z_]+)/g)) if (!inventoried.includes(m[1])) bad(SE, invLine, `${wf} uses secrets.${m[1]}, missing from the inventory`);

  // --- promote and rollback inputs the docs mention exist ----------------------------------------------------------
  const inputsOf = (wf) => {
    const src = read(wf);
    return [...src.matchAll(/^ {4}inputs:\n((?: {6}.*\n| {8}.*\n|\s*\n)*)/gm)].flatMap((m) => [...m[1].matchAll(/^ {6}([a-z_]+):$/gm)].map((x) => x[1]));
  };
  const inputs = new Set([...inputsOf('.github/workflows/promote.yml'), ...inputsOf('.github/workflows/rollback.yml'), ...inputsOf('.github/workflows/ios-sim.yml')]);
  // snake_case words in backticks that aren't workflow inputs
  const NOT_INPUTS = new Set(['workflow_dispatch', 'workflow_call', 'merge_group', 'deployment_environment', 'run_attempt']);
  for (const doc of [...walk('docs/architecture', '.md'), ...walk('docs/runbooks', '.md')]) {
    lines(doc).forEach((l, i) => {
      if (!/promote|rollback/i.test(l)) return;
      for (const t of ticks(l)) {
        const name = /^([a-z]+_[a-z_]+)(=.*)?$/.exec(t)?.[1];
        if (name && !NOT_INPUTS.has(name) && !inputs.has(name) && !/^wizwar_|_(seconds|total|count|bytes)$/.test(name) && /\binput|ticked|set\b|-f /.test(l))
          bad(doc, i + 1, `\`${name}\` is not an input of promote.yml, rollback.yml or ios-sim.yml`);
      }
    });
  }

  // --- server env vars: every one the server reads is documented; every one deploy sets is read ----------------------
  const serverSrc = walk('packages/server/src', '.ts').map((f) => read(f));
  const envRead = new Set(serverSrc.flatMap((s) => [...s.matchAll(/env(?:\.|\[['"])([A-Z][A-Z0-9_]+)/g)].map((m) => m[1])));
  const allDocs = (
    walk('docs', '.md')
      .map((f) => read(f))
      .join('\n') + read('README.md')
  ).replace(/`[^`\n]*\{[^`\n]*\}[^`\n]*`/g, (t) => expand(t).join(' '));
  // VITEST is set by the test runner; `OTEL_X_{A,B}` in a doc counts as both names
  for (const v of envRead)
    if (!['VITEST', 'NODE_ENV'].includes(v) && !new RegExp(`\`${v}(\`|=)`).test(allDocs)) problems.push(`packages/server/src reads ${v}, which no doc mentions in backticks (docs/**/*.md, README.md)`);
  for (const f of walk('deploy/k8s', '.yaml').filter((f) => /configmap/.test(f))) {
    const data = read(f).split(/^data:$/m)[1] ?? '';
    for (const m of data.matchAll(/^ {2}([A-Z][A-Z0-9_]+):/gm)) if (!envRead.has(m[1]) && !m[1].startsWith('OTEL_')) problems.push(`${f} sets ${m[1]}, which packages/server/src never reads`);
  }
  return problems.map((p) => p.replace(ROOT, ''));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = checks();
  for (const p of problems) console.log(`✗ ${p}`);
  console.log(
    problems.length ? `docs drift: ${problems.length} claim(s) disagree with the code (docs/architecture/ci.md#docs-drift)` : '✓ docs drift: CI, budget, alert, secret, input and env claims match',
  );
  if (problems.length) process.exit(1);
}

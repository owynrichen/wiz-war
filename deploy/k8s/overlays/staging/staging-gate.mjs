// Staging gate (docs/architecture/deploy-selfhosted.md#staging): the PostSync hook's second step, after the smoke
// init container wrote the deployed version to /shared/version. Plays a 2D match against the AI for one turn with
// the image commit's own packages/client/e2e/play.mjs, then records the result as the `staging/e2e` commit status
// on that commit (promote.yml reads it when `staging/e2e` from GitHub Actions is missing) before it deploys the image to prod. Runs in the Playwright image.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const REPO = 'owynrichen/wiz-war';
// the in-cluster fallback: the GitHub Actions job (ci.yml staging-e2e) posts `staging/e2e` through the public host
const CONTEXT = 'staging/e2e-cluster';
const base = process.env.BASE ?? 'http://wizwar:3000';
const token = process.env.GITHUB_STATUS_TOKEN ?? '';
const work = process.env.WORK ?? '/tmp/gate';
const version = readFileSync('/shared/version', 'utf8').trim();
const short = version.match(/\.([0-9a-f]{7,40})$/)?.[1];
if (!short) throw new Error(`can't find the commit in version ${version}`);

const gh = async (path, init = {}) => {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'wizwar-staging-gate', ...init.headers };
  if (token && !token.startsWith('REPLACE')) headers.authorization = `Bearer ${token}`;
  const r = await fetch(`https://api.github.com/repos/${REPO}${path}`, { ...init, headers });
  if (!r.ok) throw new Error(`GitHub ${path}: HTTP ${r.status}`);
  return r.json();
};
const { sha } = await gh(`/commits/${short}`);
console.log(`staging gate: ${version} (${sha})`);

let ok = false;
let summary;
try {
  // play.mjs and the e2e helpers it imports (relative `./x.mjs` only), at the image's commit
  const todo = ['play.mjs'];
  for (const seen = new Set(); todo.length;) {
    const name = todo.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${sha}/packages/client/e2e/${name}`);
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    const text = await r.text();
    writeFileSync(`${work}/${name}`, text);
    for (const [, dep] of text.matchAll(/from '\.\/([\w-]+\.(?:mjs|json))'/g)) todo.push(dep);
  }
  // the Playwright image carries the browsers, not the package: install the matching version next to the script
  execFileSync('npm', ['install', '--no-save', '--no-audit', '--no-fund', `playwright@${process.env.PW_VERSION}`], { cwd: work, stdio: 'inherit' });
  execFileSync('node', ['play.mjs'], { cwd: work, stdio: 'inherit', env: { ...process.env, BASE: base, VIEW: '2d', TURNS: '1', LIMIT_MS: '240000' }, timeout: 300_000 });
  ok = true;
  summary = 'smoke + 1-turn AI match passed';
} catch (e) {
  summary = `e2e failed: ${String(e.message).split('\n')[0]}`.slice(0, 140);
}
console.log(summary);

if (token && !token.startsWith('REPLACE')) {
  await gh(`/statuses/${sha}`, {
    method: 'POST',
    body: JSON.stringify({ state: ok ? 'success' : 'failure', context: CONTEXT, description: `${version}: ${summary}`.slice(0, 140) }),
  });
  console.log(`posted ${CONTEXT}=${ok ? 'success' : 'failure'} on ${sha}`);
} else console.log(`GITHUB_STATUS_TOKEN not set: ${CONTEXT} not posted`);
process.exit(ok ? 0 : 1);

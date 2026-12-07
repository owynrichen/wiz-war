// Take the visual regression baselines (packages/client/e2e/snapshots/visual/) from a CI run (wiz-war-830.7.5.7): the
// `visual` shard writes every new or changed screen to its e2e-logs-visual artifact when it fails. Review the images,
// then commit them. Default run: the latest failed `ci` run of the current branch.
// Usage: npm run visual:update [-- <run-id>]
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const gh = (...args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8' }).trim();
const branch = execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim();
const run = process.argv[2] ?? gh('run', 'list', '--workflow', 'ci.yml', '--branch', branch, '--status', 'failure', '--limit', '1', '--json', 'databaseId', '-q', '.[0].databaseId');
if (!run) {
  console.error(`no failed ci run on ${branch}: pass a run id`);
  process.exit(1);
}
const dir = mkdtempSync(join(tmpdir(), 'visual-'));
gh('run', 'download', run, '--name', 'e2e-logs-visual', '--dir', dir);
const from = join(dir, 'visual');
if (!existsSync(from)) {
  console.error(`run ${run}: its e2e-logs-visual artifact has no visual/ images`);
  process.exit(1);
}
const to = join(root, 'packages/client/e2e/snapshots/visual');
const files = readdirSync(from).filter((f) => f.endsWith('.webp'));
for (const f of files) copyFileSync(join(from, f), join(to, f));
console.log(`run ${run}: ${files.length} baselines updated in packages/client/e2e/snapshots/visual/\n${files.join('\n')}`);

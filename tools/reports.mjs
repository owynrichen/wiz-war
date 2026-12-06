// Problem reports from the command line (wiz-war-3e3.16, docs/architecture/problem-reports.md).
//   npm run reports                  list the newest reports
//   npm run reports -- show <id>     print one report (logs, errors, traces, server logs)
//   npm run reports -- bead <id>     download it (and its images) to var/reports/<id>/ and file a bead for it
// Reads REPORTS_URL (default https://wizwar.owynrichen.com) with REPORTS_TOKEN, or a local store with --dir <DATA_DIR>.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const dirAt = args.indexOf('--dir');
const dir = dirAt >= 0 ? join(resolve(args.splice(dirAt, 2)[1]), 'reports') : null;
const [cmd = 'list', id] = args;
const base = (process.env.REPORTS_URL ?? 'https://wizwar.owynrichen.com').replace(/\/$/, '');
const token = process.env.REPORTS_TOKEN;

async function get(path, binary = false) {
  if (dir) {
    if (path === '/api/reports')
      return {
        reports: readdirSync(dir)
          .filter((f) => /^r-.*\.json$/.test(f))
          .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
          .sort((a, b) => b.receivedAt - a.receivedAt),
      };
    const [, rid, shot, att] = path.match(/^\/api\/reports\/([\w-]+)(\/screenshot)?(?:\/attachment\/(\d))?$/);
    const ext = att !== undefined ? `a${att}.${JSON.parse(readFileSync(join(dir, `${rid}.json`), 'utf8')).attachments?.[att]?.type === 'image/webp' ? 'webp' : 'jpg'}` : shot ? 'jpg' : 'json';
    const f = join(dir, `${rid}.${ext}`);
    if (!existsSync(f)) return null;
    return shot || att !== undefined ? readFileSync(f) : JSON.parse(readFileSync(f, 'utf8'));
  }
  if (!token) throw new Error('Set REPORTS_TOKEN (or use --dir <DATA_DIR>).');
  const r = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return binary ? Buffer.from(await r.arrayBuffer()) : r.json();
}

const when = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 19);
const line = (l) => `  ${when(l.t ?? l.time ?? 0)} ${l.level ?? l.severity ?? ''} ${l.event ? `[${l.event}] ` : ''}${l.body}${l.traceId ? ` trace=${l.traceId}` : ''}`;

function summary(r) {
  return [
    `${r.id}  ${when(r.receivedAt)}  ${r.category}`,
    `  ${r.description}`,
    `  version ${r.client?.version ?? '?'}, screen ${r.client?.screen ?? '?'}, ${r.client?.['device.class'] ?? ''} ${r.client?.browser ?? ''}, ${r.client?.['display.viewport.width']}x${r.client?.['display.viewport.height']} @${r.client?.['display.dpr']}`,
    r.matchId ? `  match ${r.matchId} at move ${r.step} (replay attached: ${!!r.replay})` : '',
    r.tutorial ? `  tutorial ${r.tutorial.id}, step ${r.tutorial.step}` : '',
    r.contact ? `  contact: ${r.contact}` : '',
    r.issue ? `  GitHub issue: ${r.issue.url ?? `${r.issue.state}${r.issue.error ? ` (${r.issue.error})` : ''}`}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

if (cmd === 'list') {
  const { reports } = await get('/api/reports');
  if (!reports.length) console.log('No reports.');
  for (const r of reports) console.log(`${r.id}  ${when(r.receivedAt)}  ${r.category.padEnd(11)} ${r.matchId ? `match ${r.matchId}@${r.step}` : ''}  ${r.description.slice(0, 80)}`);
} else if ((cmd === 'show' || cmd === 'bead') && id) {
  const r = await get(`/api/reports/${id}`);
  if (!r) throw new Error(`No report ${id}`);
  if (cmd === 'show') {
    console.log(summary(r));
    console.log(`\nTraces:\n${r.traces.map((x) => `  ${when(x.t)} ${x.kind} ${x.traceId} ${x.spanId}`).join('\n')}`);
    console.log(`\nErrors:\n${r.errors.map(line).join('\n')}`);
    console.log(`\nClient logs:\n${r.logs.map(line).join('\n')}`);
    console.log(`\nServer logs:\n${r.serverLogs.map(line).join('\n')}`);
  } else {
    const out = resolve('var/reports', r.id);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'report.json'), JSON.stringify(r, null, 2));
    if (r.replay) writeFileSync(join(out, 'replay.json'), JSON.stringify(r.replay));
    const shot = r.hasScreenshot ? await get(`/api/reports/${id}/screenshot`, true) : null;
    if (shot) writeFileSync(join(out, 'screenshot.jpg'), shot);
    const pics = [];
    for (const [n, a] of (r.attachments ?? []).entries()) {
      const img = await get(`/api/reports/${id}/attachment/${n}`, true);
      if (!img) continue;
      const name = `attachment-${n + 1}.${a.type === 'image/webp' ? 'webp' : 'jpg'}`;
      writeFileSync(join(out, name), img);
      pics.push(name);
    }
    const files = ['report.json', r.replay && 'replay.json', shot && 'screenshot.jpg', ...pics].filter(Boolean).map((f) => join(out, f));
    const description = `${summary(r)}\n\nReproduce: open /?reports, pick ${r.id}, press Reproduce (or load replay.json in the replay viewer).\nFiles:\n${files.map((f) => `  ${f}`).join('\n')}`;
    const title = `Problem report (${r.category}): ${r.description.split('\n')[0].slice(0, 80)}`;
    execFileSync('bd', ['create', title, '-t', 'bug', '-l', 'problem-report', '-d', description], { stdio: 'inherit' });
  }
} else {
  console.log('Usage: npm run reports [-- list | show <id> | bead <id>] [--dir <DATA_DIR>]');
  process.exitCode = 1;
}

// CI hygiene tools: repo-hygiene (wiz-war-u2lb), npm-audit (wiz-war-f03y), and the audit exception list.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs tools
import { problems } from '../../../tools/repo-hygiene.mjs';
// @ts-expect-error plain .mjs tools
import { advisories, checkExceptions, evaluate } from '../../../tools/npm-audit.mjs';

describe('repo hygiene (tools/repo-hygiene.mjs)', () => {
  it('flags tracked node_modules and symlinks leaving the repo, and allows the rest', () => {
    const found: string[] = problems([
      { mode: '100644', path: 'packages/client/src/a.ts' },
      { mode: '120000', path: 'node_modules', target: '../wiz-war/node_modules' },
      { mode: '100644', path: 'packages/x/node_modules/y/index.js' },
      { mode: '120000', path: 'docs/link', target: '../README.md' },
      { mode: '120000', path: 'a/b/link', target: '../../../outside' },
      { mode: '120000', path: 'abs', target: '/etc/passwd' },
    ]);
    expect(found).toHaveLength(5);
    expect(found.join('\n')).not.toContain('docs/link');
    expect(found.join('\n')).toContain('a/b/link');
  });

  it('passes on this checkout (git ls-files)', () => {
    expect(() => execFileSync('node', ['tools/repo-hygiene.mjs'], { cwd: join(__dirname, '../../..'), stdio: 'pipe' })).not.toThrow();
  });
});

const report = (vulns: Record<string, { severity: string; via: unknown[] }>) => ({ vulnerabilities: vulns });
const adv = (id: number, severity: string) => ({ source: id, url: `https://github.com/advisories/GHSA-${id}`, severity, title: `t${id}` });

describe('npm audit summary (tools/npm-audit.mjs)', () => {
  const runtime = report({ ws: { severity: 'critical', via: [adv(1, 'critical')] }, x: { severity: 'critical', via: ['ws'] } });
  const full = report({ ws: { severity: 'critical', via: [adv(1, 'critical')] }, vite: { severity: 'high', via: [adv(2, 'high')] } });

  it('reads advisories, not the packages that only depend on them', () => {
    expect(advisories(runtime)).toEqual([{ id: 'GHSA-1', pkg: 'ws', severity: 'critical', title: 't1' }]);
  });

  it('fails on a critical runtime advisory and warns on high', () => {
    const r = evaluate(runtime, full, []);
    expect(r.errors).toHaveLength(1);
    expect(r.warnings.join()).toContain('GHSA-2');
  });

  it('accepts an unexpired exception, not an expired one', () => {
    const now = Date.parse('2026-12-09');
    expect(evaluate(runtime, full, [{ id: 'GHSA-1', reason: 'no fix yet', expires: '2027-01-01' }], now).errors).toEqual([]);
    expect(evaluate(runtime, full, [{ id: 'GHSA-1', reason: 'no fix yet', expires: '2026-12-01' }], now).errors).toHaveLength(1);
  });

  it('requires a reason and an expiry at most 90 days out', () => {
    const now = Date.parse('2026-12-09');
    expect(checkExceptions([{ id: 'GHSA-1', reason: '', expires: '2027-01-01' }], now)).toHaveLength(1);
    expect(checkExceptions([{ id: 'GHSA-1', reason: 'r', expires: '2027-12-01' }], now)).toHaveLength(1);
    expect(checkExceptions(JSON.parse(readFileSync(join(__dirname, '../../../tools/audit-exceptions.json'), 'utf8')))).toEqual([]);
  });
});

describe('workflow action pinning (wiz-war-9d7k)', () => {
  it('pins every third-party action to a full commit SHA with a version comment', () => {
    const dir = join(__dirname, '../../../.github/workflows');
    const bad: string[] = [];
    for (const f of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
      for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
        const m = line.match(/^\s*-?\s*uses:\s*(\S+)(.*)$/);
        if (!m || m[1].startsWith('./')) continue;
        if (!/@[0-9a-f]{40}$/.test(m[1]) || !/^\s+# v\d+(\.\d+)*\s*$/.test(m[2])) bad.push(`${f}: ${line.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

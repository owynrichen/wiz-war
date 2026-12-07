import { describe, expect, it } from 'vitest';
import { plan, SHARDS } from '../../../tools/ci-plan.mjs';

const names = (p: { e2e: { name: string }[] }) => p.e2e.map((s) => s.name);
const lane = (l: string) =>
  Object.entries(SHARDS as Record<string, { lane: string }>)
    .filter(([, s]) => s.lane === l)
    .map(([n]) => n);

describe('CI plan (tools/ci-plan.mjs)', () => {
  it('runs the fast e2e lane on a pull request', () => {
    expect(names(plan({ event: 'pull_request', files: ['packages/client/src/Game.tsx'] }))).toEqual(lane('pr'));
  });
  it('adds the main lane on a push to main, and the slow lane nightly, on demand or with the label', () => {
    expect(names(plan({ event: 'push', files: ['packages/engine/src/x.ts'] }))).toEqual([...lane('pr'), ...lane('main')]);
    expect(names(plan({ event: 'merge_group', files: ['packages/engine/src/x.ts'] }))).toEqual([...lane('pr'), ...lane('main')]);
    for (const p of [plan({ event: 'schedule' }), plan({ event: 'workflow_dispatch' }), plan({ event: 'pull_request', labels: ['full-e2e'], files: ['a.ts'] })])
      expect(names(p)).toEqual(Object.keys(SHARDS));
  });
  it('skips e2e for docs-only changes, but not when the changes are unknown', () => {
    const docs = plan({ event: 'push', files: ['docs/architecture/ci.md', 'README.md', 'specs/001/tasks.md'] });
    expect(docs.code).toBe(false);
    expect(docs.e2e).toEqual([]);
    expect(plan({ event: 'push', files: ['docs/x.md', '.github/workflows/ci.yml'] }).code).toBe(true);
    expect(plan({ event: 'push', files: null }).code).toBe(true);
  });
  it('lists every suite of a shard', () => {
    for (const s of plan({ event: 'schedule' }).e2e) expect(s.suites.length).toBeGreaterThan(0);
  });
  it('runs the phone suites in WebKit as an iPhone on every pull request (G1)', () => {
    const wk = plan({ event: 'pull_request', files: ['a.ts'] }).e2e.find((s) => s.name === 'webkit-phone');
    expect(wk?.browser).toBe('webkit');
    expect(wk?.env.E2E_PHONE).toBe('440x796');
    expect(wk?.suites.split(' ')).toContain('frameTiming');
    for (const s of plan({ event: 'schedule' }).e2e) expect(s.browser).toBe(s.name.startsWith('webkit-') ? 'webkit' : 'chromium');
  });
  it('validates the k8s manifests only when they (or the check) change', () => {
    expect(plan({ event: 'push', files: ['deploy/k8s/base/deployment.yaml'] }).k8s).toBe(true);
    expect(plan({ event: 'push', files: ['packages/engine/src/x.ts'] }).k8s).toBe(false);
    expect(plan({ event: 'push', files: null }).k8s).toBe(true);
  });
});

describe('flaky-test quarantine (tools/quarantine.mjs)', () => {
  it('every entry has a bead and an expiry at most 14 days out, and an expired entry stops protecting', async () => {
    const { active, problems } = await import('../../../tools/quarantine.mjs');
    const ok = { suite: 'a', bead: 'wiz-war-tx7', expires: '2026-12-10' };
    expect(problems({ e2e: [ok], vitest: [] }, '2026-12-07')).toEqual([]);
    expect(problems({ e2e: [{ suite: 'b', expires: '2026-12-10' }], vitest: [] }, '2026-12-07')).toEqual(['b: no bead']);
    expect(problems({ e2e: [{ ...ok, expires: '2027-02-01' }], vitest: [] }, '2026-12-07')).toHaveLength(1);
    expect(active([ok], '2026-12-11')).toEqual([]);
    expect(active([ok], '2026-12-10')).toEqual([ok]);
  });
});

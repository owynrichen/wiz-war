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
  it('validates the k8s manifests only when they (or the check) change', () => {
    expect(plan({ event: 'push', files: ['deploy/k8s/base/deployment.yaml'] }).k8s).toBe(true);
    expect(plan({ event: 'push', files: ['packages/engine/src/x.ts'] }).k8s).toBe(false);
    expect(plan({ event: 'push', files: null }).k8s).toBe(true);
  });
});

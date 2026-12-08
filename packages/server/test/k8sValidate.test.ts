import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { withoutKsops } from '../../../tools/k8s-validate.mjs';
import { asTag, pinnedTag, smoke } from '../../../scripts/smoke-deploy.mjs';

describe('k8s validation (tools/k8s-validate.mjs)', () => {
  it('swaps the KSOPS generator for the placeholder Secret template', () => {
    const k = 'kind: Kustomization\nresources:\n  - ../../base\ngenerators:\n  - secret-generator.yaml\nimages: []\n';
    expect(withoutKsops(k)).toBe('kind: Kustomization\nresources:\n  - secret.example.yaml\n  - ../../base\nimages: []\n');
    expect(withoutKsops('kind: K\nresources:\n- ../../base\ngenerators:\n- secret-generator.yaml\n')).toBe('kind: K\nresources:\n- secret.example.yaml\n- ../../base\n');
    expect(withoutKsops('resources:\n  - a.yaml\n')).toBe('resources:\n  - a.yaml\n');
  });
});

describe('committed k8s secrets', () => {
  const files = execFileSync('git', ['ls-files', 'deploy/k8s'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  it('are SOPS-encrypted (secret.enc.yaml) or placeholder templates (secret.example.yaml)', () => {
    for (const f of files.filter((x) => /secret\.enc\.yaml$/.test(x))) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).toMatch(/\nsops:\n/);
      expect(text, f).toMatch(/ENC\[/);
    }
    for (const f of files.filter((x) => /secret\.example\.yaml$/.test(x))) {
      for (const block of readFileSync(f, 'utf8')
        .split(/^stringData:\n/m)
        .slice(1))
        for (const [, v] of block.split(/^---/m)[0].matchAll(/^ {2}[A-Za-z_]+: (.+)$/gm)) expect(v, f).toMatch(/^REPLACE_WITH_/);
    }
  });
});

describe('k8s observability', () => {
  it('provisions the same Grafana dashboard and datasources as the compose stack', () => {
    for (const [k8s, compose] of [
      ['grafana/wizwar-overview.json', 'grafana/dashboards/wizwar-overview.json'],
      ['grafana/wizwar-client-perf.json', 'grafana/dashboards/wizwar-client-perf.json'],
      ['grafana/wizwar-gameplay.json', 'grafana/dashboards/wizwar-gameplay.json'],
      ['grafana/wizwar-slo.json', 'grafana/dashboards/wizwar-slo.json'],
      ['grafana/wizwar-logs.json', 'grafana/dashboards/wizwar-logs.json'],
      ['grafana/datasources.yaml', 'grafana/provisioning/datasources/datasources.yaml'],
      ['grafana/dashboards.yaml', 'grafana/provisioning/dashboards/dashboards.yaml'],
      ['loki-config.yaml', 'loki.yaml'],
    ])
      expect(readFileSync(`deploy/k8s/observability/${k8s}`, 'utf8'), k8s).toBe(readFileSync(`deploy/observability/${compose}`, 'utf8'));
  });
});

describe('deploy smoke test (scripts/smoke-deploy.mjs)', () => {
  const res = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body }) as Response;
  it('reads the pinned prod tag', () => {
    expect(pinnedTag()).toMatch(/^[\w.-]+$/);
  });
  it('passes when server and client report the deployed tag', async () => {
    const fetchImpl = async (u: URL | string) => (String(u).endsWith('/api/health') ? res({ ok: true }) : res({ version: '0.1.0+5.abc', client: '0.1.0+5.abc' }));
    expect(await smoke('http://x', asTag('0.1.0+5.abc'), { tries: 1, fetchImpl })).toEqual({ ok: true, version: '0.1.0+5.abc', smokeMatches: false });
  });
  it('fails on a version mismatch or an error', async () => {
    const old = async () => res({ version: '0.1.0+4.def', client: '0.1.0+4.def' });
    expect((await smoke('http://x', '0.1.0-5.abc', { tries: 1, fetchImpl: old })).ok).toBe(false);
    const down = async () => res({}, 502);
    expect(await smoke('http://x', '0.1.0-5.abc', { tries: 1, fetchImpl: down })).toEqual({ ok: false, error: 'HTTP 502/502' });
  });
});

describe('k8s staging overlay (wiz-war-czh.2)', () => {
  const k = readFileSync('deploy/k8s/overlays/staging/kustomization.yaml', 'utf8');
  it('stays apart from prod: own namespace, no GitHub issues, staging telemetry', () => {
    expect(k).toMatch(/^namespace: wizwar-staging$/m);
    expect(k).toMatch(/path: \/data\/GITHUB_ISSUES\n\s+value: '0'/);
    expect(k).toMatch(/path: \/data\/OTEL_RESOURCE_ATTRIBUTES\n\s+value: deployment\.environment=staging/);
  });
  it("runs the gate's Playwright image at the repo's playwright version", () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages['node_modules/playwright'].version;
    const hook = readFileSync('deploy/k8s/overlays/staging/gate-hook.yaml', 'utf8');
    expect(hook).toContain(`image: mcr.microsoft.com/playwright:v${lock}-noble`);
    expect(hook).toMatch(new RegExp(`name: PW_VERSION\\n\\s+value: ${lock.replaceAll('.', '\\.')}\\n`));
  });
});

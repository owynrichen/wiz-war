import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { withoutKsops } from '../../../tools/k8s-validate.mjs';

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
      ['grafana/datasources.yaml', 'grafana/provisioning/datasources/datasources.yaml'],
      ['grafana/dashboards.yaml', 'grafana/provisioning/dashboards/dashboards.yaml'],
    ])
      expect(readFileSync(`deploy/k8s/observability/${k8s}`, 'utf8'), k8s).toBe(readFileSync(`deploy/observability/${compose}`, 'utf8'));
  });
});

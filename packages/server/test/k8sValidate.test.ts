import { describe, expect, it } from 'vitest';
import { withoutKsops } from '../../../tools/k8s-validate.mjs';

describe('k8s validation (tools/k8s-validate.mjs)', () => {
  it('swaps the KSOPS generator for the placeholder Secret template', () => {
    const k = 'kind: Kustomization\nresources:\n  - ../../base\ngenerators:\n  - secret-generator.yaml\nimages: []\n';
    expect(withoutKsops(k)).toBe('kind: Kustomization\nresources:\n  - secret.example.yaml\n  - ../../base\nimages: []\n');
    expect(withoutKsops('resources:\n  - a.yaml\n')).toBe('resources:\n  - a.yaml\n');
  });
});

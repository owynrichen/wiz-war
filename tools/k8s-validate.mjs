// Renders every Kustomize target under deploy/k8s and validates it with kubeconform (strict, plus the CRD catalog for
// Argo CD, Traefik and k3s' HelmChartConfig). docs/architecture/deploy-selfhosted.md#validation.
// SOPS-encrypted secrets can't be decrypted here, so a target's KSOPS generator (`generators: [secret-generator.yaml]`)
// is swapped for its plaintext placeholder template (`secret.example.yaml`) in a temporary copy.
// Usage: npm run k8s:validate   (needs `kustomize` and `kubeconform` on PATH, or KUSTOMIZE / KUBECONFORM set)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TARGETS = ['overlays/prod', 'observability', 'argocd', 'traefik'];
const CRD_CATALOG = 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json';
const GENERATOR = /\ngenerators:\n {2}- secret-generator\.yaml\n/;

/** A kustomization with its KSOPS generator replaced by the placeholder Secret template. */
export function withoutKsops(text) {
  if (!GENERATOR.test(text)) return text;
  return text.replace(GENERATOR, '\n').replace(/\nresources:\n/, '\nresources:\n  - secret.example.yaml\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const kustomize = process.env.KUSTOMIZE || 'kustomize';
  const kubeconform = process.env.KUBECONFORM || 'kubeconform';
  const tmp = mkdtempSync(join(tmpdir(), 'k8s-validate-'));
  let failed = false;
  try {
    cpSync('deploy/k8s', tmp, { recursive: true });
    for (const target of TARGETS) {
      const file = join(tmp, target, 'kustomization.yaml');
      if (!existsSync(file)) continue;
      writeFileSync(file, withoutKsops(readFileSync(file, 'utf8')));
      const rendered = execFileSync(kustomize, ['build', join(tmp, target)], { encoding: 'utf8' });
      console.log(`== ${target}`);
      try {
        const out = execFileSync(kubeconform, ['-strict', '-summary', '-schema-location', 'default', '-schema-location', CRD_CATALOG, '-'], { input: rendered, encoding: 'utf8' });
        process.stdout.write(out);
      } catch (e) {
        failed = true;
        process.stdout.write(String(e.stdout ?? e));
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  process.exit(failed ? 1 : 0);
}

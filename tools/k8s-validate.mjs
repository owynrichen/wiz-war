// Renders every Kustomize target under deploy/k8s and validates it with kubeconform (strict, plus the CRD catalog for
// Argo CD, Traefik and k3s' HelmChartConfig). docs/architecture/deploy-selfhosted.md#validation.
// SOPS-encrypted secrets can't be decrypted here, so a target's KSOPS generator (`generators: [secret-generator.yaml]`)
// is swapped for its plaintext placeholder template (`secret.example.yaml`) in a temporary copy.
// Usage: npm run k8s:validate   (needs `kustomize` and `kubeconform` on PATH, or KUSTOMIZE / KUBECONFORM set)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Kustomize directories, or single manifests (.yaml) applied by hand
export const TARGETS = ['overlays/prod', 'overlays/staging', 'examples/generic', 'observability', 'argocd', 'argocd/root.yaml', 'traefik', 'ops'];
const CRD_CATALOG = 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json';
const GENERATOR = /\ngenerators:\n {0,2}- secret-generator\.yaml\n/;

/** A kustomization with its KSOPS generator replaced by the placeholder Secret template. */
export function withoutKsops(text) {
  if (!GENERATOR.test(text)) return text;
  return text.replace(GENERATOR, '\n').replace(/\nresources:\n( *)/, '\nresources:\n$1- secret.example.yaml\n$1');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const kustomize = process.env.KUSTOMIZE || 'kustomize';
  const kubeconform = process.env.KUBECONFORM || 'kubeconform';
  const tmp = mkdtempSync(join(tmpdir(), 'k8s-validate-'));
  let failed = false;
  try {
    cpSync('deploy/k8s', tmp, { recursive: true });
    for (const target of TARGETS) {
      const file = target.endsWith('.yaml') ? join(tmp, target) : join(tmp, target, 'kustomization.yaml');
      if (!existsSync(file)) continue;
      let rendered;
      if (target.endsWith('.yaml')) rendered = readFileSync(file, 'utf8');
      else {
        writeFileSync(file, withoutKsops(readFileSync(file, 'utf8')));
        rendered = execFileSync(kustomize, ['build', join(tmp, target)], { encoding: 'utf8' });
      }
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

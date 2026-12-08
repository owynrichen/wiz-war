// Post-deploy smoke test (docs/runbooks/rollback.md): checks /api/health and that /api/version (server and client)
// matches the deployed image tag. Usage:
//   node scripts/smoke-deploy.mjs https://wizwar.example.com [tag] [--tries N]   (5 s apart, default 12)
// The tag defaults to the one pinned in deploy/k8s/overlays/prod/kustomization.yaml. Exits 1 on a mismatch.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Image tags can't contain `+`, so the image job writes the version's `+` as `-`; compare in tag form. */
export const asTag = (version) => String(version ?? '').replaceAll('+', '-');

export function pinnedTag(text = readFileSync('deploy/k8s/overlays/prod/kustomization.yaml', 'utf8')) {
  return text.match(/name: ghcr\.io\/owynrichen\/wiz-war\n\s*newTag: (\S+)/)?.[1];
}

export async function smoke(base, tag, { tries = 12, delayMs = 5000, fetchImpl = fetch } = {}) {
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      const h = await fetchImpl(new URL('/api/health', base));
      const v = await fetchImpl(new URL('/api/version', base));
      if (!h.ok || !v.ok) throw new Error(`HTTP ${h.status}/${v.status}`);
      const { version, client } = await v.json();
      if (asTag(version) === tag && asTag(client) === tag) return { ok: true, version };
      last = `want ${tag}, got server ${version} client ${client}`;
    } catch (e) {
      last = e.message;
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, delayMs));
  }
  return { ok: false, error: last };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--tries');
  const tries = at >= 0 ? Number(args.splice(at, 2)[1]) : 12;
  const [base, tag = pinnedTag()] = args;
  if (!base || !tag) {
    console.error('usage: node scripts/smoke-deploy.mjs <base url> [image tag] [--tries N]');
    process.exit(2);
  }
  const r = await smoke(base, tag, { tries });
  console.log(r.ok ? `smoke ok: ${base} runs ${r.version}` : `smoke failed: ${base}: ${r.error}`);
  process.exit(r.ok ? 0 : 1);
}

// Fast git poller for Argo CD (wiz-war-czh.27, docs/architecture/deploy-selfhosted.md#fast-sync): Argo CD is LAN only,
// so GitHub's push webhook can't reach it and it falls back to its 3-minute poll. This watches the branches the
// Wiz-War Applications track through GitHub's public smart-HTTP ref advertisement (what `git ls-remote` reads; no
// token, no API rate limit) every POLL_SECONDS, and when a branch tip moves it annotates the Applications on it with
// argocd.argoproj.io/refresh=normal, so Argo CD fetches and auto-syncs within seconds. Outbound only (GitHub and the
// Kubernetes API); nothing is exposed. Plain node:22, no dependencies.
//   WATCH="main=wizwar-prod,wizwar-observability,wizwar-apps;staging-deploy=wizwar-staging" node git-poller.mjs
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SA = '/var/run/secrets/kubernetes.io/serviceaccount';

/** "main=a,b;staging-deploy=c" -> { main: ['a', 'b'], 'staging-deploy': ['c'] } */
export function parseWatch(s) {
  const out = {};
  for (const part of String(s ?? '').split(';')) {
    const [branch, apps] = part.split('=').map((x) => x?.trim());
    if (branch && apps)
      out[branch] = apps
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
  }
  return out;
}

/** Branch tips from a git-upload-pack ref advertisement (pkt-line text). */
export function parseRefs(text) {
  const tips = {};
  for (const m of String(text).matchAll(/([0-9a-f]{40}) refs\/heads\/([^\s\0]+)/g)) tips[m[2]] = m[1];
  return tips;
}

export async function fetchTips(repo, fetchImpl = fetch) {
  const r = await fetchImpl(`${repo.replace(/\/$/, '')}/info/refs?service=git-upload-pack`, {
    headers: { 'user-agent': 'git/2.45 wizwar-git-poller/1', 'git-protocol': 'version=1' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`info/refs: HTTP ${r.status}`);
  return parseRefs(await r.text());
}

/** Branches whose tip moved since `prev` (none on the first look, when `prev` is empty). */
export function moved(prev, tips, branches) {
  return branches.filter((b) => prev[b] && tips[b] && prev[b] !== tips[b]);
}

async function refresh(app, { fetchImpl = fetch } = {}) {
  const token = readFileSync(`${SA}/token`, 'utf8');
  const ns = process.env.APP_NAMESPACE || readFileSync(`${SA}/namespace`, 'utf8').trim();
  const api = `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`;
  const r = await fetchImpl(`${api}/apis/argoproj.io/v1alpha1/namespaces/${ns}/applications/${app}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/merge-patch+json' },
    body: JSON.stringify({ metadata: { annotations: { 'argocd.argoproj.io/refresh': 'normal' } } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`refresh ${app}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}

// realpath: a ConfigMap mount is a symlink (/x/f.mjs -> ..data/f.mjs) and import.meta.url is the resolved file
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const repo = process.env.REPO_URL || 'https://github.com/owynrichen/wiz-war.git';
  const watch = parseWatch(process.env.WATCH);
  const every = (Number(process.env.POLL_SECONDS) || 15) * 1000;
  const log = (o) => console.log(JSON.stringify({ time: new Date().toISOString(), ...o }));
  if (!Object.keys(watch).length) {
    console.error('WATCH is empty');
    process.exit(2);
  }
  log({ msg: 'watching', repo, watch, seconds: every / 1000 });
  let prev = {};
  for (;;) {
    try {
      const tips = await fetchTips(repo);
      for (const b of moved(prev, tips, Object.keys(watch))) {
        for (const app of watch[b])
          await refresh(app).then(
            () => log({ msg: 'refresh', branch: b, sha: tips[b], app }),
            (e) => log({ msg: 'refresh failed', branch: b, app, error: e.message }),
          );
      }
      if (!Object.keys(prev).length) log({ msg: 'tips', tips: Object.fromEntries(Object.keys(watch).map((b) => [b, tips[b]])) });
      prev = { ...prev, ...tips };
    } catch (e) {
      log({ msg: 'poll failed', error: e.message });
    }
    await new Promise((r) => setTimeout(r, every));
  }
}

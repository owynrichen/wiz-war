// Post-deploy smoke test (docs/runbooks/rollback.md, docs/architecture/change-safety.md G3). Checks /api/health and
// that /api/version (server and client) matches the deployed image tag, then, unless --shallow:
//   - HTML is no-cache, a hashed /static file and a `?v=` model are immutable; CSP is set; X-Robots-Tag only on
//     staging (--staging, or a hostname with "staging" in it);
//   - over the WebSocket: permessage-deflate is negotiated, a new guest starts a 1v1 against the AI, plays a turn
//     (end move or pass), sees the AI reply, and leaves (conceding). The match is flagged `smoke`: the server never
//     stores it, lists it or records it in analytics, and purges it and its guest when it ends;
//   - with SMOKE_METRICS_TOKEN (or PROMETHEUS_METRICS_TOKEN) set: GET /api/health?deep=1 reports the data dir
//     writable and the OTel collector and GitHub reachable from the pod.
// It uses one guest, one match and a handful of messages per run, well inside the abuse limits. Usage:
//   node scripts/smoke-deploy.mjs https://wizwar.example.com [tag] [--staging] [--shallow] [--tries N]
// --tries (or SMOKE_TRIES; default 12, 5 s apart) is how long to wait for the version to go live.
// deploy/k8s/observability/smoke-deploy.mjs is a byte-for-byte copy for the synthetic probe's ConfigMap (kustomize
// can't load files outside its directory); `cp scripts/smoke-deploy.mjs deploy/k8s/observability/` after editing.
// The tag defaults to the one pinned in deploy/k8s/overlays/prod/kustomization.yaml. Exits 1 on any failure.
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
      const { version, client, smokeMatches } = await v.json();
      if (asTag(version) === tag && asTag(client) === tag) return { ok: true, version, smokeMatches: !!smokeMatches };
      last = `want ${tag}, got server ${version} client ${client}`;
    } catch (e) {
      last = e.message;
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, delayMs));
  }
  return { ok: false, error: last };
}

const IMMUTABLE = /\bimmutable\b/;

/** Cache and security headers. Returns a list of problems (empty: all good). */
export async function checkHeaders(base, { staging = false, fetchImpl = fetch } = {}) {
  const bad = [];
  const html = await fetchImpl(new URL('/', base));
  const body = await html.text();
  const cc = html.headers.get('cache-control') ?? '';
  if (!/\bno-cache\b/.test(cc)) bad.push(`/ Cache-Control "${cc}", want no-cache`);
  if (!html.headers.get('content-security-policy')) bad.push('/ has no Content-Security-Policy');
  const robots = html.headers.get('x-robots-tag');
  if (staging && !/noindex/.test(robots ?? '')) bad.push(`X-Robots-Tag "${robots}" on staging, want noindex`);
  if (!staging && robots) bad.push(`X-Robots-Tag "${robots}" on prod, want none`);
  const hashed = body.match(/\/static\/[\w.-]+\.(?:js|css)/)?.[0];
  if (!hashed) bad.push('no /static/ file linked from /');
  else {
    const r = await fetchImpl(new URL(hashed, base));
    await r.arrayBuffer();
    const c = r.headers.get('cache-control') ?? '';
    if (!r.ok || !IMMUTABLE.test(c) || /no-store/.test(c)) bad.push(`${hashed}: HTTP ${r.status}, Cache-Control "${c}", want immutable`);
  }
  const model = await fetchImpl(new URL('/assets/models/die.glb?v=smoke', base));
  await model.arrayBuffer();
  const mc = model.headers.get('cache-control') ?? '';
  if (!model.ok || !IMMUTABLE.test(mc)) bad.push(`/assets/models/die.glb?v=: HTTP ${model.status}, Cache-Control "${mc}", want immutable`);
  return bad;
}

/** The preferred way to end a turn: end move, then draw or pass a response; else anything but conceding. */
export function pickAction(actions) {
  const order = ['endMoveCast', 'draw', 'respond', 'endEffect', 'discard', 'choose'];
  for (const type of order) {
    const a = actions.find((x) => x.action?.type === type && (type !== 'respond' || !x.action.cardId));
    if (a) return a.action;
  }
  return actions.find((x) => x.action?.type !== 'concede')?.action ?? null;
}

/**
 * A 1v1 against the AI over the WebSocket: start, play until the AI has the turn, see it act, then leave.
 * `WebSocketImpl` is the `ws` package's class (it exposes the negotiated extensions and takes an Origin), or anything
 * with its `on`/`send`/`close` shape (the synthetic probe adapts Node's built-in WebSocket and passes
 * `requireDeflate: false`, checking deflate on its own handshake instead).
 */
export async function playMatch(base, { WebSocketImpl, timeoutMs = 60_000, log = () => {}, requireDeflate = true } = {}) {
  const url = new URL('/ws', base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocketImpl(url, { origin: new URL(base).origin, perMessageDeflate: true });
  const step = { deflate: false, guest: false, started: false, played: 0, aiReplied: false, left: false };
  try {
    await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error(`timed out (${JSON.stringify(step)})`)), timeoutMs);
      const send = (m) => ws.send(JSON.stringify(m));
      let matchId = null;
      let seat = null;
      let readySent = false;
      let waitingFrom = null;
      let lastSeq = -1;
      ws.on('error', (e) => fail(e));
      ws.on('close', (code) => !step.left && fail(new Error(`socket closed ${code} (${JSON.stringify(step)})`)));
      ws.on('open', () => {
        step.deflate = /permessage-deflate/.test(ws.extensions ?? '');
        if (!step.deflate && requireDeflate) return fail(new Error(`permessage-deflate not negotiated (extensions "${ws.extensions}")`));
        send({ t: 'auth', name: 'Smoke test' });
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.t === 'error') return fail(new Error(`server error: ${msg.message}`));
        if (msg.t === 'reload') return fail(new Error(`server wants client protocol ${msg.protocol}: update playMatch`));
        if (msg.t === 'welcome' && !step.guest) {
          step.guest = true;
          log('guest session open');
          send({ t: 'create', settings: { name: 'smoke', maxPlayers: 2, aiFill: 'casual', smoke: true, disconnectPolicy: 'forfeit', reconnectSeconds: 5, turnSeconds: 0 } });
        } else if (msg.t === 'match' && !step.started && msg.match.status === 'lobby') {
          matchId = msg.match.id;
          step.started = true;
          send({ t: 'start', matchId });
        } else if (msg.t === 'state' && msg.matchId === matchId) {
          seat = msg.seat;
          if (!readySent) {
            readySent = true;
            send({ t: 'ready', matchId });
          }
          if (msg.loading) return;
          const seq = msg.view?.seq ?? 0;
          // anything after the hand-over is the AI's doing, even when its last move already hands us the turn (or a
          // counter prompt) back in the same update (wiz-war-nwq5)
          if (waitingFrom !== null && seq > waitingFrom) {
            step.aiReplied = true;
            log(`AI acted (seq ${waitingFrom} -> ${seq})`);
          }
          if (step.aiReplied && !step.left) {
            step.left = true;
            send({ t: 'leave' });
            return;
          }
          if (msg.actions.length && seq !== lastSeq) {
            if (step.played >= 12) return fail(new Error('still our turn after 12 actions'));
            const a = pickAction(msg.actions);
            if (!a) return fail(new Error('no legal action to play'));
            lastSeq = seq;
            step.played++;
            log(`played ${a.type} as ${seat} at seq ${seq}`);
            send({ t: 'action', matchId, action: a });
          } else if (!msg.actions.length && step.played && waitingFrom === null) waitingFrom = seq; // the AI's turn
        } else if (msg.t === 'lobby' && step.left) {
          clearTimeout(timer);
          ok();
        }
      });
    });
    return { ok: true, ...step };
  } catch (e) {
    return { ok: false, error: e.message, ...step };
  } finally {
    ws.close();
  }
}

/** GET /api/health?deep=1 with the metrics token: the pod's own dependencies. */
export async function deepHealth(base, token, { fetchImpl = fetch } = {}) {
  const r = await fetchImpl(new URL('/api/health?deep=1', base), { headers: { Authorization: `Bearer ${token}` } });
  const body = await r.json();
  if (!body.checks) return { ok: false, error: 'no deep report (wrong token, or an older server)' };
  const failed = Object.entries(body.checks)
    .filter(([, c]) => !c.ok)
    .map(([k, c]) => `${k} (status ${c.status ?? '-'})`);
  return failed.length ? { ok: false, error: `failing: ${failed.join(', ')}`, checks: body.checks } : { ok: true, checks: body.checks };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--tries');
  const tries = at >= 0 ? Number(args.splice(at, 2)[1]) : Number(process.env.SMOKE_TRIES ?? 12);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const [base, tag = pinnedTag()] = args.filter((a) => !a.startsWith('--'));
  if (!base || !tag) {
    console.error('usage: node scripts/smoke-deploy.mjs <base url> [image tag] [--staging] [--shallow] [--tries N]');
    process.exit(2);
  }
  const r = await smoke(base, tag, { tries });
  if (!r.ok) {
    console.log(`smoke failed: ${base}: ${r.error}`);
    process.exit(1);
  }
  console.log(`smoke: ${base} runs ${r.version}`);
  if (flags.has('--shallow')) process.exit(0);
  const staging = flags.has('--staging') || /staging/.test(new URL(base).hostname);
  const problems = await checkHeaders(base, { staging });
  for (const p of problems) console.log(`smoke failed: headers: ${p}`);
  if (!problems.length) console.log(`smoke: cache and security headers ok (${staging ? 'staging' : 'prod'})`);
  // a server that would store a smoke match as a real one (before smokeMatches) is not played against
  let game = { ok: true };
  if (r.smokeMatches) {
    const { WebSocket } = await import('ws');
    game = await playMatch(base, { WebSocketImpl: WebSocket, log: (x) => console.log(`smoke: ${x}`) });
    console.log(game.ok ? `smoke: played a turn vs the AI and left (${game.played} action(s), deflate on)` : `smoke failed: match: ${game.error}`);
  } else console.log('smoke: server predates smoke matches, match skipped');
  const token = process.env.SMOKE_METRICS_TOKEN || process.env.PROMETHEUS_METRICS_TOKEN;
  let deep = { ok: true };
  if (token) {
    deep = await deepHealth(base, token).catch((e) => ({ ok: false, error: e.message }));
    console.log(deep.ok ? `smoke: dependencies ok ${JSON.stringify(deep.checks)}` : `smoke failed: dependencies: ${deep.error}`);
  } else console.log('smoke: no SMOKE_METRICS_TOKEN, dependency check skipped');
  const ok = !problems.length && game.ok && deep.ok;
  console.log(ok ? `smoke ok: ${base}` : `smoke failed: ${base}`);
  process.exit(ok ? 0 : 1);
}

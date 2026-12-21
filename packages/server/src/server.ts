import { createReadStream, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { getVersion } from '../../../scripts/version.mjs';
import { MatchManager, type ServerMessage } from './match.js';
import { dispatch } from '@wizwar/host';
import { buildOfflinePacks, type OfflinePacks } from './offlinePacks.js';
import { MAX_OFFLINE_RESULT_BYTES } from './offlineResults.js';
import { ReplayPool, type ReplayPoolOptions } from './offlineReplay.js';
import type { MatchStore } from './store.js';
import { geoFromHeaders, uxEventsFromOtlp, type AnalyticsStore } from './analytics.js';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { checkClientMessage, CLIENT_MESSAGE_TYPES, clientProtocolOk, english, m, MAX_CLIENT_MESSAGE_BYTES, PROTOCOL_VERSION, RuleError, type Msg } from '@wizwar/engine';

/** An error reply: English `message` plus `msg` for the player's language. */
const errorMsg = (x: Msg) => ({ t: 'error' as const, message: english(x), msg: x });
import { cleanName, csp, originAllowed, SECURITY_HEADERS, TokenBucket, ValidationError, WindowCounter } from './security.js';
import {
  ATTR_CLIENT_ADDRESS,
  ATTR_ERROR_TYPE,
  ATTR_EXCEPTION_MESSAGE,
  ATTR_EXCEPTION_STACKTRACE,
  ATTR_EXCEPTION_TYPE,
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
  ATTR_NETWORK_PROTOCOL_NAME,
  ATTR_URL_PATH,
} from '@opentelemetry/semantic-conventions';
import { context, INVALID_SPAN_CONTEXT, trace } from '@opentelemetry/api';
import { PackStore, startPackRetention } from './packs.js';
import { packRoutes } from './packRoutes.js';
import { ATTR, extractContext, failSpan, log, securityEvent, SpanKind, tracer } from './telemetry.js';
import { clientErrorAttributes } from './clientErrors.js';
import { metrics, observeServer, PrometheusReader, since } from './metrics.js';
import { AiPool, defaultAiWorkers } from './aiPool.js';
import { closeCategory, event, EVT, guestHash } from './events.js';
import { anonymiseReplay, MAX_REPORT_BYTES, sanitizeReport, serverLogsFor, type ReportStore } from './reports.js';
import { issueDraft, type IssueQueue } from './githubIssues.js';
import { envResourceAttributes, recentLogs, sampledSpanContext } from './telemetry.js';
import { optedOut, otlpHeaders, relayTarget, sanitizeOtlp, SIGNALS, type Signal } from './telemetryRelay.js';

const here = fileURLToPath(new URL('.', import.meta.url));
export const REPO_ROOT = resolve(here, '../../..');
const ASSETS_DIR = join(REPO_ROOT, 'assets');
/** The publisher's card and board scans, for private comparison only: git-ignored, filled by npm run art:fetch-reference. */
const PRIVATE_ASSETS_DIR = join(REPO_ROOT, 'assets-private');
const CLIENT_DIR = join(REPO_ROOT, 'packages/client/dist');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.webm': 'audio/webm',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function withHeaders(res: ServerResponse, host?: string) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  res.setHeader('Content-Security-Policy', csp(host));
}

const IMMUTABLE = 'public, max-age=31536000, immutable';
const SHARE_FILE = /^(og-image\.jpg|favicon\.ico|robots\.txt|site\.webmanifest|icons\/[a-z0-9-]+\.(png|svg))$/;
const SHARE_CACHE = 'public, max-age=86400';

/**
 * Caching (wiz-war-830.7.5.13): content-addressed URLs are cached forever: the build's hashed /static/ files and art
 * tagged `?v=<rev>` from the art manifest. Everything else (index.html, version.json, untagged art) is revalidated
 * on each use against its ETag, so an update shows at once and an unchanged file costs a 304. Art whose file name
 * carries its own content hash (`name-<10 hex>.ext`, e.g. voice lines) is cached forever too (wiz-war-on7).
 */
export function cacheControl(rel: string, versioned: boolean, isAsset: boolean): string {
  const hashedName = isAsset && /-[0-9a-f]{10}(\.[a-z0-9]+)+$/.test(rel);
  if (versioned || hashedName || (!isAsset && rel.startsWith('static/'))) return IMMUTABLE;
  // link-preview art and icons (wiz-war-op7): fixed URLs that crawlers and Cloudflare may cache for a day
  if (!isAsset && SHARE_FILE.test(rel)) return SHARE_CACHE;
  return 'no-cache';
}

function serveFile(req: IncomingMessage, res: ServerResponse, root: string, rel: string, versioned = false): boolean {
  const file = normalize(join(root, rel));
  if (!file.startsWith(root + sep) && file !== root) return false;
  if (!existsSync(file)) return false;
  const st = statSync(file);
  if (!st.isFile()) return false;
  const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const headers = { 'Cache-Control': cacheControl(rel, versioned, root === ASSETS_DIR), ETag: etag };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end();
    return true;
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', ...headers });
  createReadStream(file).pipe(res);
  return true;
}

const PROD_ORIGIN = 'https://wizwar.owynrichen.com';

/**
 * index.html for a non-prod site (SITE_ENV, e.g. staging; wiz-war-czh.2): the title says so, the share links and
 * canonical URL point at this site's own origin instead of prod's, robots are told not to index it, and
 * `<meta name="wizwar-env">` tells the client to show its banner.
 */
export function envIndexHtml(html: string, siteEnv: string, origin: string): string {
  const label = siteEnv.toUpperCase();
  return html
    .replace(/<title>([^<]*)<\/title>/, (_, x) => `<title>${label} · ${x}</title>`)
    .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")([^"]*)"/g, (_, a, x) => `${a}${x} (${siteEnv})"`)
    .replaceAll(PROD_ORIGIN, origin || PROD_ORIGIN)
    .replace('</head>', `  <meta name="robots" content="noindex, nofollow" />\n    <meta name="wizwar-env" content="${siteEnv.replace(/[^a-z0-9-]/gi, '')}" />\n  </head>`);
}

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/**
 * Envelope of every client → server WebSocket message: `t` names the message, other fields depend on it.
 * `traceparent` / `tracestate` (optional) carry W3C Trace Context so the server's spans for this message join the
 * client's trace (there are no HTTP headers per WebSocket message); malformed values are ignored.
 */
export interface ClientMessage {
  t: string;
  /** W3C traceparent, e.g. `00-<32 hex trace id>-<16 hex span id>-01` */
  traceparent?: string;
  /** W3C tracestate (vendor data), only read with a valid traceparent */
  tracestate?: string;
  [k: string]: any;
}

const MESSAGE_TYPES = new Set<string>(CLIENT_MESSAGE_TYPES);

/** Rule and validation errors are the player's doing: not span errors. */
const isUserError = (e: unknown) => e instanceof RuleError || e instanceof ValidationError;

/** Routes that are not traced: kubelet health probes and Prometheus scrapes. */
export const UNTRACED = new Set(['/api/health', '/metrics']);

/** Low-cardinality http.route for a path. */
function routeOf(path: string) {
  if (['/api/health', '/api/version', '/api/matches', '/api/client-errors', '/api/analytics', '/metrics'].includes(path)) return path;
  if (/^\/api\/matches\/[^/]+\/replay$/.test(path)) return '/api/matches/:id/replay';
  if (path.startsWith('/api/telemetry/')) return '/api/telemetry/v1/:signal';
  if (path === '/api/reports' || path === '/api/reports/session') return path;
  if (path.startsWith('/api/report-files/')) return '/api/report-files/:key';
  if (/^\/api\/reports\/[^/]+\/screenshot$/.test(path)) return '/api/reports/:id/screenshot';
  if (/^\/api\/reports\/[^/]+\/attachment\/\d+$/.test(path)) return '/api/reports/:id/attachment/:n';
  if (path.startsWith('/api/reports/')) return '/api/reports/:id';
  if (path.startsWith('/assets/')) return '/assets/*';
  return '/*';
}

export interface ServerOptions {
  /** persistence; omit for an in-memory server */
  store?: MatchStore;
  /** extra allowed WebSocket origins (default: same host only) */
  allowedOrigins?: string[];
  /** trust X-Forwarded-For for client IPs (behind a reverse proxy) */
  trustProxy?: boolean;
  proxyTrust?: ProxyTrust;
  limits?: Partial<Limits>;
  /** AI worker threads (default AI_WORKERS, else one per spare core up to 4; 0 = AI decides inline on the event loop) */
  aiWorkers?: number;
  /** offline result replays: worker count, queue, per-address and time bounds (wiz-war-vpct) */
  offlineReplay?: ReplayPoolOptions;
  /** override the reported version (default: derived from git, or APP_VERSION) */
  version?: string;
  /** directory of the built client (default: packages/client/dist) */
  clientDir?: string;
  /** serve GET /metrics in the Prometheus format (default: PROMETHEUS_METRICS=1) */
  prometheus?: PrometheusReader;
  /** env for the client telemetry relay target (default process.env) */
  env?: Record<string, string | undefined>;
  /** gameplay analytics store (wiz-war-zkq): finished matches and client UX events; off when absent */
  analytics?: AnalyticsStore;
  /** bearer token for GET /api/analytics (default ANALYTICS_TOKEN); the endpoint is 404 without one */
  analyticsToken?: string;
  /** problem reports (wiz-war-3e3.16); POST /api/reports answers 404 without a store */
  reports?: ReportStore;
  /** files a GitHub issue for each report (wiz-war-a6k); off without it */
  issues?: IssueQueue;
  /** this site's public origin, for links in issues (default: the first ALLOWED_ORIGINS entry) */
  publicUrl?: string;
  /** bearer token for the admin report endpoints (default REPORTS_TOKEN); they are 404 without one */
  reportsToken?: string;
  /** published card packs (specs/012-card-creator); the /api/packs routes answer 404 without it */
  packs?: PackStore;
  /** the data directory, checked for writes by GET /api/health?deep=1 */
  dataDir?: string;
  /** fetch for the deep health check's egress probes (tests); default fetch */
  probeFetch?: typeof fetch;
  /** forwarder for relayed client telemetry (tests); default fetch */
  forward?: (url: string, body: string, headers: Record<string, string>) => Promise<unknown>;
}

export interface Limits {
  /** max WebSocket message size, bytes */
  maxPayload: number;
  /** messages per second per connection (sustained) and burst */
  msgRate: number;
  msgBurst: number;
  /** dropped messages before the connection is closed */
  maxDropped: number;
  /** concurrent connections per IP */
  connectionsPerIp: number;
  /** new guest identities per IP per minute */
  newGuestsPerMinute: number;
  /** heartbeat interval, ms */
  heartbeatMs: number;
  /** new matches per minute, per address and per guest */
  matchCreatesPerMinute: number;
  /** matches with AI seats in play at once, per host guest and per address */
  aiMatchesPerGuest: number;
  aiMatchesPerIp: number;
  /** client error reports per address per minute, and in total per minute */
  clientErrorsPerMinute: number;
  clientErrorsTotalPerMinute: number;
  /** client telemetry batches (relay) per address per minute, and in total per minute */
  clientTelemetryPerMinute: number;
  clientTelemetryTotalPerMinute: number;
  /** problem reports per address and per guest per hour, and in total per hour */
  reportsPerHour: number;
  reportsTotalPerHour: number;
  /** lobby list broadcasts are coalesced over this window, ms */
  lobbyCoalesceMs: number;
  /** replay downloads per address per minute, and of those that found no match (guessing ids) */
  replaysPerMinute: number;
  replayMissesPerMinute: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxPayload: MAX_CLIENT_MESSAGE_BYTES,
  msgRate: 20,
  msgBurst: 40,
  maxDropped: 100,
  connectionsPerIp: 20,
  newGuestsPerMinute: 10,
  heartbeatMs: 30_000,
  matchCreatesPerMinute: 10,
  aiMatchesPerGuest: 3,
  aiMatchesPerIp: 6,
  clientErrorsPerMinute: 10,
  clientErrorsTotalPerMinute: 300,
  clientTelemetryPerMinute: 30,
  clientTelemetryTotalPerMinute: 1200,
  reportsPerHour: 5,
  reportsTotalPerHour: 60,
  lobbyCoalesceMs: 100,
  replaysPerMinute: 30,
  replayMissesPerMinute: 5,
};

const MAX_CLIENT_ERROR_BYTES = 8 * 1024;
const MAX_CLIENT_TELEMETRY_BYTES = 64 * 1024;

export interface ProxyTrust {
  /** Peers (addresses or CIDRs) that are allowed to vouch for `Cf-Connecting-Ip`: the cloudflared tunnel. */
  cidrs?: string[];
  /** Shared secret that the edge sends in `X-Wizwar-Edge` (a Cloudflare request-header rule); compared in constant time. */
  edgeSecret?: string;
}

const EDGE_HEADER = 'x-wizwar-edge';

const blockLists = new WeakMap<string[], net.BlockList>();
function inCidrs(ip: string, cidrs: string[]): boolean {
  const addr = ip.replace(/^::ffff:/i, '');
  const family = net.isIP(addr);
  if (!family) return false;
  let list = blockLists.get(cidrs);
  if (!list) {
    list = new net.BlockList();
    for (const c of cidrs) {
      const [base, bits] = c.trim().split('/');
      const f = net.isIP(base);
      if (!f) continue;
      const type = f === 4 ? 'ipv4' : 'ipv6';
      if (bits === undefined) list.addAddress(base, type);
      else if (Number.isInteger(Number(bits))) list.addSubnet(base, Number(bits), type);
    }
    blockLists.set(cidrs, list);
  }
  return list.check(addr, family === 4 ? 'ipv4' : 'ipv6');
}

export function parseProxyTrust(env: NodeJS.ProcessEnv = process.env): ProxyTrust {
  return {
    cidrs: (env.TRUSTED_PROXY_CIDRS ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
    edgeSecret: env.CF_EDGE_SECRET || undefined,
  };
}

/**
 * The client address for rate limits. With TRUST_PROXY=1 the proxy's own `X-Forwarded-For` entry is used. Cloudflare's
 * `Cf-Connecting-Ip` (the real client whatever the hop count) is believed only when the request provably came through
 * cloudflared: the `X-Wizwar-Edge` header carries `CF_EDGE_SECRET`, or the connecting hop (the last `X-Forwarded-For`
 * entry the proxy appended, else the socket) is in `TRUSTED_PROXY_CIDRS`. If either is configured and neither holds,
 * the header is ignored (a LAN client can't pick its address) and the hop's own address is used. With neither
 * configured it keeps the older behaviour (trust the header) and startup warns.
 */
export function clientIp(headers: IncomingMessage['headers'], remote: string | undefined, trustProxy: boolean, trust: ProxyTrust = {}): string {
  if (!trustProxy) return remote || 'unknown';
  const xff = String(headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const strict = !!(trust.cidrs?.length || trust.edgeSecret);
  if (!strict) {
    const cf = String(headers['cf-connecting-ip'] ?? '').trim();
    return cf || xff[0] || remote || 'unknown';
  }
  const hop = xff[xff.length - 1] ?? remote;
  let edge = false;
  if (trust.edgeSecret) {
    const got = Buffer.from(String(headers[EDGE_HEADER] ?? ''));
    const want = Buffer.from(trust.edgeSecret);
    edge = got.length === want.length && timingSafeEqual(got, want);
  }
  if (!edge && trust.cidrs?.length && hop) edge = inCidrs(hop, trust.cidrs);
  if (edge) {
    const cf = String(headers['cf-connecting-ip'] ?? '').trim();
    if (net.isIP(cf)) return cf;
    return xff[0] ?? remote ?? 'unknown';
  }
  return hop || 'unknown';
}

export function startServer(port = Number(process.env.PORT ?? 3000), opts: ServerOptions = {}) {
  const sockets = new Map<string, Set<WebSocket>>();
  const send = (guestId: string, msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    metrics().messageSize.record(data.length, { [ATTR.messageType]: msg.t });
    for (const ws of sockets.get(guestId) ?? []) if (ws.readyState === ws.OPEN) ws.send(data);
  };
  const version = opts.version ?? getVersion();
  const clientDir = opts.clientDir ?? CLIENT_DIR;
  /** Version of the client bundle currently on disk (rebuilds are picked up without a restart). */
  const clientVersion = () => {
    try {
      return JSON.parse(readFileSync(join(clientDir, 'version.json'), 'utf8')).version as string;
    } catch {
      return null;
    }
  };
  const limits: Limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const aiWorkers = opts.aiWorkers ?? defaultAiWorkers();
  const aiPool = aiWorkers > 0 ? new AiPool({ size: aiWorkers }) : undefined;
  let replayPool: ReplayPool | undefined;
  const replays = () =>
    (replayPool ??= new ReplayPool({ size: Number(process.env.OFFLINE_REPLAY_WORKERS) || 1, maxQueue: Number(process.env.OFFLINE_REPLAY_QUEUE) || undefined, ...opts.offlineReplay }));
  const manager = new MatchManager({
    send,
    aiPool,
    aiDelay: Number(process.env.AI_DELAY ?? 600),
    store: opts.store,
    analytics: opts.analytics,
    version,
    clientVersion,
    aiMatchesPerGuest: limits.aiMatchesPerGuest,
    aiMatchesPerIp: limits.aiMatchesPerIp,
    packs: opts.packs,
    isOnline: (id) => sockets.has(id),
    lobbyCoalesceMs: limits.lobbyCoalesceMs,
  });

  const allowlist =
    opts.allowedOrigins ??
    (process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === '1';
  const proxyTrust = opts.proxyTrust ?? parseProxyTrust();
  const ipOf = (req: IncomingMessage) => clientIp(req.headers, req.socket.remoteAddress, trustProxy, proxyTrust);
  const connectionsByIp = new Map<string, number>();
  const replaysByIp = new WindowCounter(limits.replaysPerMinute, 60_000);
  const replayMissesByIp = new WindowCounter(limits.replayMissesPerMinute, 60_000);
  const newGuests = new WindowCounter(limits.newGuestsPerMinute, 60_000);
  const createsByIp = new WindowCounter(limits.matchCreatesPerMinute, 60_000);
  const createsByGuest = new WindowCounter(limits.matchCreatesPerMinute, 60_000);
  const clientErrorsByIp = new WindowCounter(limits.clientErrorsPerMinute, 60_000);
  // shared offline results (specs/017-offline-play): a device flushes its outbox in one go, so a burst is normal
  const offlineResultsByIp = new WindowCounter(30, 60_000);
  // the same finished game counts once: an outbox resend after a lost answer, or a record posted over and over (wiz-war-nhll.5.9)
  const offlineSeen = new Set<string>();
  const OFFLINE_SEEN_MAX = 20_000;
  const clientErrorsTotal = new WindowCounter(limits.clientErrorsTotalPerMinute, 60_000);

  const reportsByIp = new WindowCounter(limits.reportsPerHour, 3_600_000);
  const reportsByGuest = new WindowCounter(limits.reportsPerHour, 3_600_000);
  const reportsTotal = new WindowCounter(limits.reportsTotalPerHour, 3_600_000);
  const clientTelemetryByIp = new WindowCounter(limits.clientTelemetryPerMinute, 60_000);
  const clientTelemetryTotal = new WindowCounter(limits.clientTelemetryTotalPerMinute, 60_000);
  const env = opts.env ?? process.env;
  // a non-prod deployment (staging): noindex everywhere, its own robots.txt and index.html (envIndexHtml)
  const siteEnv = (env.SITE_ENV ?? '').trim().toLowerCase();
  const forward = opts.forward ?? ((url: string, body: string, headers: Record<string, string>) => fetch(url, { method: 'POST', body, headers, signal: AbortSignal.timeout(5000) }));

  /** Read a JSON body of at most `max` bytes; answers 413 itself when it is larger. */
  const readJson = (req: IncomingMessage, res: ServerResponse, ip: string, max: number, reason: string, done: (body: unknown) => void) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        if (!res.headersSent) {
          securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: reason });
          json(res, 413, { error: 'Too large' });
        }
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (res.headersSent) return;
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        body = null;
      }
      // runs in the request's 'end' listener, outside handle()'s try: a throw here would take the process down
      try {
        done(body);
      } catch (e) {
        metrics().errors.add(1, { [ATTR_ERROR_TYPE]: (e as Error)?.name ?? 'Error' });
        log('ERROR', 'Unhandled error handling a request body', {
          [ATTR.reason]: reason,
          [ATTR_EXCEPTION_TYPE]: (e as Error)?.name ?? 'Error',
          [ATTR_EXCEPTION_MESSAGE]: String((e as Error)?.message ?? e),
        });
        if (!res.headersSent) json(res, 500, { error: 'Internal error' });
      }
    });
  };

  /** POST /api/telemetry/v1/<signal>: OTLP/JSON from the browser, scrubbed and forwarded to the collector. */
  const clientTelemetry = (req: IncomingMessage, res: ServerResponse, signal: Signal) => {
    const ip = ipOf(req);
    const path = `/api/telemetry/v1/${signal}`;
    if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
    if (!originAllowed(req.headers.origin || undefined, req.headers.host, allowlist)) {
      securityEvent('origin_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR_URL_PATH]: path });
      return json(res, 403, { error: 'Origin not allowed' });
    }
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) {
      req.resume();
      return json(res, 415, { error: 'OTLP/JSON only' });
    }
    const target = relayTarget(signal, env);
    // client UX events (log records) are also kept for gameplay analytics, with or without a collector
    const analytics = signal === 'logs' ? opts.analytics : undefined;
    if (optedOut(req.headers) || (!target && !analytics)) {
      // accepted and dropped: the client needn't retry
      req.resume();
      metrics().clientTelemetry.add(1, { 'wizwar.telemetry.signal': signal, 'wizwar.telemetry.outcome': target ? 'opted_out' : 'dropped' });
      return json(res, 200, {});
    }
    if (!clientTelemetryByIp.hit(ip) || !clientTelemetryTotal.hit('*')) {
      securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'client_telemetry' });
      req.resume();
      return json(res, 429, { error: 'Too many requests' });
    }
    readJson(req, res, ip, MAX_CLIENT_TELEMETRY_BYTES, 'client_telemetry_too_large', (body) => {
      const clean = sanitizeOtlp(signal, body, envResourceAttributes(env));
      if (!clean) {
        securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'client_telemetry_malformed' });
        return json(res, 400, { error: 'Bad OTLP/JSON' });
      }
      if (analytics)
        try {
          // from the raw body (allowlisted there): the relay's scrub drops the guest and device ids the analytics
          // pseudonymise; only the country (never the address or city) comes from the request
          analytics.ingest(uxEventsFromOtlp(body, Date.now(), { secret: analytics.secret, geo: geoFromHeaders(req.headers) }));
        } catch (e) {
          log('WARN', 'Could not store client analytics events', { [ATTR_ERROR_TYPE]: (e as Error)?.name ?? 'Error' });
        }
      if (!target) return json(res, 200, {});
      metrics().clientTelemetry.add(1, { 'wizwar.telemetry.signal': signal, 'wizwar.telemetry.outcome': 'forwarded' });
      // the browser's spans must not be sent with the server's trace context: forward outside any span
      context.with(trace.deleteSpan(context.active()), () =>
        forward(target, JSON.stringify(clean), { ...otlpHeaders(env), 'Content-Type': 'application/json' }).catch((e) =>
          log('WARN', 'Could not forward client telemetry', { [ATTR_ERROR_TYPE]: (e as Error)?.name ?? 'Error', 'wizwar.telemetry.signal': signal }),
        ),
      );
      json(res, 200, {});
    });
  };

  const clientErrors = (req: IncomingMessage, res: ServerResponse) => {
    const ip = ipOf(req);
    if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
    if (!originAllowed(req.headers.origin || undefined, req.headers.host, allowlist)) {
      securityEvent('origin_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR_URL_PATH]: '/api/client-errors' });
      return json(res, 403, { error: 'Origin not allowed' });
    }
    if (!clientErrorsByIp.hit(ip) || !clientErrorsTotal.hit('*')) {
      securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'client_errors' });
      req.resume();
      return json(res, 429, { error: 'Too many reports' });
    }
    readJson(req, res, ip, MAX_CLIENT_ERROR_BYTES, 'client_error_too_large', (body) => {
      const attrs = clientErrorAttributes(body);
      if (!attrs) {
        securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'client_error_malformed' });
        return json(res, 400, { error: 'Bad report' });
      }
      log('ERROR', 'client error', attrs, 'wizwar.client.error');
      metrics().clientErrors.add(1, { 'wizwar.client.error.kind': String(attrs['wizwar.client.error.kind']) });
      res.writeHead(204).end();
    });
  };

  const bearerOk = (req: IncomingMessage, token: string | undefined) => {
    const given = Buffer.from(String(req.headers.authorization ?? ''));
    const want = Buffer.from(`Bearer ${token}`);
    return !!token && given.length === want.length && timingSafeEqual(given, want);
  };

  // Moderator sessions (wiz-war-atjk): the viewer trades the reports token once for a random session id in an HttpOnly,
  // SameSite=Strict cookie scoped to the reports and pack-moderation endpoints, so no script ever holds the token.
  const MOD_COOKIE = 'wz_mod';
  const MOD_SESSION_MS = 8 * 3_600_000;
  const modSessions = new Map<string, number>();
  const modLoginsByIp = new WindowCounter(10, 60_000);
  const cookieOf = (req: IncomingMessage, name: string) => {
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return undefined;
  };
  const modCookies = (req: IncomingMessage, value: string, maxAgeS: number) => {
    const secure =
      req.headers['x-forwarded-proto'] === 'https' || (req.socket as { encrypted?: boolean }).encrypted || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host ?? ''));
    return ['/api/reports', '/api/admin/packs'].map((p) => `${MOD_COOKIE}=${value}; Path=${p}; HttpOnly; SameSite=Strict; Max-Age=${maxAgeS}${secure ? '; Secure' : ''}`);
  };
  /** The reports token as a bearer header (scripts, `npm run reports`), or a live moderator session cookie. */
  const moderatorOk = (req: IncomingMessage) => {
    if (req.headers.authorization) {
      // a wrong bearer token counts as a failed login, so guessing it is throttled like the session login (WS6)
      const ip = ipOf(req);
      if (modLoginsByIp.blocked(ip)) return (securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'moderator_login' }), false);
      if (bearerOk(req, opts.reportsToken ?? env.REPORTS_TOKEN)) return true;
      modLoginsByIp.hit(ip);
      return false;
    }
    const id = cookieOf(req, MOD_COOKIE);
    const exp = id ? modSessions.get(id) : undefined;
    if (!id || exp === undefined) return false;
    if (exp < Date.now()) return (modSessions.delete(id), false);
    // cookies ride along on cross-site requests: anything that changes state must come from an allowed origin
    return req.method === 'GET' || (!!req.headers.origin && originAllowed(req.headers.origin, req.headers.host, allowlist));
  };
  /** POST /api/reports/session {token}: start a session; DELETE: end it. */
  const modSession = (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'DELETE') {
      const id = cookieOf(req, MOD_COOKIE);
      if (id) modSessions.delete(id);
      res.setHeader('Set-Cookie', modCookies(req, '', 0));
      return void res.writeHead(204).end();
    }
    const ip = ipOf(req);
    const token = opts.reportsToken ?? env.REPORTS_TOKEN;
    if (req.method !== 'POST' || !token || !originAllowed(req.headers.origin || undefined, req.headers.host, allowlist)) return json(res, 404, { error: 'not found' });
    if (!modLoginsByIp.hit(ip)) {
      securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'moderator_login' });
      req.resume();
      return json(res, 429, { error: 'Too many attempts' });
    }
    readJson(req, res, ip, 1024, 'moderator_login_too_large', (body) => {
      const given = Buffer.from(String((body as { token?: unknown } | null)?.token ?? ''));
      const want = Buffer.from(token);
      if (given.length !== want.length || !timingSafeEqual(given, want)) {
        securityEvent('auth_failed', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'moderator_login' });
        return json(res, 404, { error: 'not found' });
      }
      const now = Date.now();
      for (const [k, v] of modSessions) if (v < now) modSessions.delete(k);
      const id = randomBytes(32).toString('base64url');
      modSessions.set(id, now + MOD_SESSION_MS);
      res.setHeader('Set-Cookie', modCookies(req, id, MOD_SESSION_MS / 1000));
      res.writeHead(204).end();
    });
  };

  /** POST /api/reports: a player's problem report (wiz-war-3e3.16, docs/architecture/problem-reports.md). */
  const fileReport = (req: IncomingMessage, res: ServerResponse) => {
    const store = opts.reports!;
    const ip = ipOf(req);
    if (!originAllowed(req.headers.origin || undefined, req.headers.host, allowlist)) {
      securityEvent('origin_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR_URL_PATH]: '/api/reports' });
      return json(res, 403, { error: 'Origin not allowed' });
    }
    const token = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
    const guestId = token ? manager.guestIdForToken(token) : undefined;
    if (!reportsByIp.hit(ip) || (guestId && !reportsByGuest.hit(guestId)) || !reportsTotal.hit('*')) {
      securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'problem_reports' });
      req.resume();
      return json(res, 429, { error: 'Too many reports' });
    }
    readJson(req, res, ip, MAX_REPORT_BYTES, 'problem_report_too_large', (body) => {
      const r = sanitizeReport(body);
      if (!r) {
        securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'problem_report_malformed' });
        return json(res, 400, { error: 'Bad report' });
      }
      const replay = guestId && r.matchId ? manager.reportReplayFor(r.matchId, guestId) : null;
      const serverLogs = serverLogsFor(
        recentLogs(),
        { matchId: replay ? r.matchId : undefined, guestHash: guestId ? guestHash(guestId) : undefined, traceIds: r.traces.map((x) => x.traceId) },
        Date.now(),
      );
      const saved = store.save({
        ...r,
        ...(guestId ? { reporter: store.reporter(guestId) } : {}),
        // a match the reporter isn't seated in is not theirs to attach
        ...(r.matchId && !replay ? { matchId: undefined } : {}),
        ...(replay ? { replay: anonymiseReplay(replay), step: replay.actions.length } : {}),
        serverLogs,
      });
      // the public GitHub issue (wiz-war-a6k): built now, while the names to remove are known; posted by the queue
      if (opts.issues) {
        const origin = (opts.publicUrl ?? env.PUBLIC_URL ?? allowlist[0] ?? '').replace(/\/$/, '');
        const key = store.publicKey(saved.id);
        const pub = `${origin}/api/report-files/${key}`;
        const full = saved.publish === 'full';
        const names = [guestId ? manager.guests.get(guestId)?.name : undefined, replay?.name, ...(replay?.seats.map((x) => x.name) ?? [])].filter((x): x is string => !!x);
        const draft = issueDraft(saved, saved.publish ?? 'summary', names, {
          ref: key.slice(0, 12),
          viewer: `${origin}/?reports=${key.slice(0, 12)}`,
          ...(full && saved.hasScreenshot ? { screenshot: `${pub}/screenshot` } : {}),
          ...(full && saved.attachments?.length ? { attachments: saved.attachments.map((_, n) => `${pub}/attachment/${n}`) } : {}),
          ...(full && saved.replay ? { replay: `${pub}/replay` } : {}),
        });
        store.setIssue(saved.id, { state: 'pending', draft, attempts: 0 });
        opts.issues.add(saved.id);
      }
      const sc = sampledSpanContext();
      event(EVT.problemReport, {
        'wizwar.report.id': saved.id,
        'wizwar.report.category': saved.category,
        'wizwar.report.screenshot': saved.hasScreenshot,
        'wizwar.report.attachments': saved.attachments?.length ?? 0,
        ...(saved.matchId ? { [ATTR.matchId]: saved.matchId } : {}),
        ...(sc ? { 'wizwar.report.server_trace_id': sc.traceId } : {}),
      });
      metrics().problemReports.add(1, { 'wizwar.report.category': saved.category });
      json(res, 201, { id: saved.id });
    });
  };

  /** GET /api/report-files/:key/(screenshot|attachment/:n|replay): what a player chose to publish on the GitHub
   * issue (wiz-war-a6k), behind an unguessable per-report key (HMAC with the store's salt), while the report is kept. */
  const publicReportFile = (req: IncomingMessage, res: ServerResponse, key: string, what: string) => {
    const store = opts.reports;
    const id = store && req.method === 'GET' ? store.byPublicKey(key) : null;
    const r = id ? store!.get(id) : null;
    if (!store || !id || !r || r.publish !== 'full') return json(res, 404, { error: 'not found' });
    const headers = { 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" };
    if (what === 'screenshot') {
      const img = store.screenshot(id);
      return img ? res.writeHead(200, { ...headers, 'Content-Type': 'image/jpeg' }).end(img) : json(res, 404, { error: 'not found' });
    }
    if (what === 'replay')
      // its seed and actions reveal every hand and the deck order: never while the match is still being played
      return r.replay && (!r.matchId || (manager.matches.get(r.matchId)?.status ?? 'finished') === 'finished')
        ? res.writeHead(200, { ...headers, 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="wizwar-replay-${id}.json"` }).end(JSON.stringify(r.replay))
        : json(res, 404, { error: 'not found' });
    const a = store.attachment(id, Number(what.split('/')[1]));
    return a ? res.writeHead(200, { ...headers, 'Content-Type': a.type }).end(a.data) : json(res, 404, { error: 'not found' });
  };

  /** GET /api/reports[/:id[/screenshot]]: the admin viewer and `npm run reports` (REPORTS_TOKEN). */
  const reportsAdmin = (req: IncomingMessage, res: ServerResponse, path: string) => {
    const store = opts.reports;
    if (store && path === '/api/reports/session') return modSession(req, res);
    if (!store || req.method !== 'GET' || !moderatorOk(req)) return json(res, 404, { error: 'not found' });
    res.setHeader('Cache-Control', 'no-store');
    if (path === '/api/reports')
      return json(res, 200, {
        reports: store.list(),
        links: { grafana: env.GRAFANA_URL || null, tempoUid: env.GRAFANA_TEMPO_UID || 'tempo', logsUid: env.GRAFANA_LOGS_UID || null },
      });
    const shot = path.match(/^\/api\/reports\/([\w-]{1,40})\/screenshot$/);
    if (shot) {
      const img = store.screenshot(shot[1]);
      if (!img) return json(res, 404, { error: 'not found' });
      return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(img);
    }
    const att = path.match(/^\/api\/reports\/([\w-]{1,40})\/attachment\/(\d)$/);
    if (att) {
      const a = store.attachment(att[1], Number(att[2]));
      if (!a) return json(res, 404, { error: 'not found' });
      return res.writeHead(200, { 'Content-Type': a.type, 'X-Content-Type-Options': 'nosniff' }).end(a.data);
    }
    const one = path.match(/^\/api\/reports\/([\w-]{1,40})$/);
    const r = one ? store.get(one[1]) : null;
    return r ? json(res, 200, r) : json(res, 404, { error: 'not found' });
  };

  const packsApi = opts.packs
    ? packRoutes({
        packs: opts.packs,
        reports: opts.reports,
        json,
        readJson,
        ipOf,
        originOk: (req) => originAllowed(req.headers.origin || undefined, req.headers.host, allowlist),
        guestOf: (req) => {
          const token = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
          const id = token ? manager.guestIdForToken(token) : undefined;
          const g = id ? manager.guests.get(id) : undefined;
          return g ? { id: g.id, name: g.name } : null;
        },
        moderator: moderatorOk,
        securityEvent: (name, attrs) => securityEvent(name as never, attrs as never),
        matchCards: (id) => manager.customCardsOf(id),
      })
    : null;

  const stopRetention = opts.packs
    ? startPackRetention(
        opts.packs,
        (id) => manager.matches.has(id),
        ({ expired, purged }) => {
          if (expired.length) metrics().packsExpired.add(expired.length, { 'wizwar.pack.outcome': 'expired' });
          if (purged.length) metrics().packsExpired.add(purged.length, { 'wizwar.pack.outcome': 'purged' });
          if (expired.length || purged.length) event('wizwar.pack.retention', { 'wizwar.pack.expired': expired.length, 'wizwar.pack.purged': purged.length });
        },
      )
    : null;

  const prometheus = opts.prometheus;
  const metricsAllowed = (req: IncomingMessage) => {
    const token = process.env.PROMETHEUS_METRICS_TOKEN;
    if (token) return bearerOk(req, token);
    // without a token only direct scrapes (inside the compose network) are allowed, not requests via the proxy
    return !req.headers['x-forwarded-for'] && !req.headers.forwarded;
  };

  /** GET /api/health?deep=1 (behind the metrics token): the dependencies a deploy needs, for the post-deploy smoke
   * test. Only booleans and HTTP statuses come back: no URLs, tokens or bodies. Cached briefly, so it can't be used
   * to make the pod hammer GitHub or the collector. */
  const probeFetch = opts.probeFetch ?? fetch;
  let offlinePacks: OfflinePacks | undefined;
  let deepCache: { at: number; body: Promise<Record<string, unknown>> } | null = null;
  const deepHealth = async () => {
    const dataDir = (() => {
      if (!opts.dataDir) return { ok: true, configured: false };
      const f = join(opts.dataDir, `.health-${randomUUID()}`);
      try {
        writeFileSync(f, 'ok');
        rmSync(f, { force: true });
        return { ok: true, configured: true };
      } catch {
        return { ok: false, configured: true };
      }
    })();
    const otelTarget = relayTarget('traces', { ...env, CLIENT_TELEMETRY: undefined });
    const status = async (p: Promise<Response>) => {
      try {
        return (await p).status;
      } catch {
        return 0;
      }
    };
    const [otel, github] = await Promise.all([
      otelTarget
        ? status(
            probeFetch(otelTarget, { method: 'POST', body: '{"resourceSpans":[]}', headers: { ...otlpHeaders(env), 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000) }),
          ).then((s) => ({
            ok: s >= 200 && s < 300,
            configured: true,
            status: s,
          }))
        : { ok: true, configured: false },
      opts.issues
        ? opts.issues.probe().then((p) => ({ ok: p.ok, issues: true, status: p.status, queued: p.queued }))
        : status(probeFetch('https://api.github.com/rate_limit', { headers: { 'User-Agent': 'wizwar-health' }, signal: AbortSignal.timeout(5000) })).then((s) => ({
            ok: s === 200,
            issues: false,
            status: s,
          })),
    ]);
    return { ok: dataDir.ok && otel.ok && github.ok, version, checks: { dataDir, otel, github } };
  };

  const handle = (req: IncomingMessage, res: ServerResponse, path: string, versioned = false, deep = false) => {
    if (path === '/metrics' && prometheus) {
      if (!metricsAllowed(req)) return json(res, 404, { error: 'not found' });
      void prometheus.text().then(
        (body) => res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' }).end(body),
        () => json(res, 500, { error: 'metrics unavailable' }),
      );
      return;
    }
    if (path === '/api/analytics') {
      const token = opts.analyticsToken ?? process.env.ANALYTICS_TOKEN;
      const given = Buffer.from(String(req.headers.authorization ?? ''));
      const want = Buffer.from(`Bearer ${token}`);
      if (!token || !opts.analytics || given.length !== want.length || !timingSafeEqual(given, want)) return json(res, 404, { error: 'not found' });
      return json(res, 200, opts.analytics.report());
    }
    const sig = path.match(/^\/api\/telemetry\/v1\/(traces|metrics|logs)$/);
    if (sig && SIGNALS.includes(sig[1] as Signal)) return clientTelemetry(req, res, sig[1] as Signal);
    if (path.startsWith('/api/telemetry/')) return json(res, 404, { error: 'not found' });
    if (packsApi && (path.startsWith('/api/packs') || path.startsWith('/api/admin/packs') || /^\/api\/matches\/[^/]+\/cards$/.test(path)) && packsApi(req, res, path)) return;
    if (path === '/api/health' && deep && metricsAllowed(req)) {
      if (!deepCache || Date.now() - deepCache.at > 30_000) deepCache = { at: Date.now(), body: deepHealth() };
      res.setHeader('Cache-Control', 'no-store');
      void deepCache.body.then((b) => json(res, 200, b));
      return;
    }
    if (path === '/api/health') return json(res, 200, { ok: true, version });
    // smokeMatches: this server keeps `smoke` matches out of the store and analytics (scripts/smoke-deploy.mjs)
    if (path === '/api/version') return json(res, 200, { version, client: clientVersion(), smokeMatches: true });
    if (path === '/api/offline/packs') {
      // what a device downloads for offline play (specs/017-offline-play): built once per server run
      offlinePacks ??= buildOfflinePacks(ASSETS_DIR, join(REPO_ROOT, 'data'), version);
      res.setHeader('Cache-Control', 'no-cache');
      return json(res, 200, offlinePacks);
    }
    if (path === '/api/offline/results' && req.method === 'POST') {
      const ip = ipOf(req);
      if (!originAllowed(req.headers.origin || undefined, req.headers.host, allowlist)) {
        securityEvent('origin_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR_URL_PATH]: path });
        return json(res, 403, { error: 'Origin not allowed' });
      }
      if (!offlineResultsByIp.hit(ip)) {
        securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'offline_results' });
        req.resume();
        return json(res, 429, { error: 'Too many results' });
      }
      return readJson(req, res, ip, MAX_OFFLINE_RESULT_BYTES, 'offline_result_too_large', (body) => {
        const b = body as { seed?: unknown; actions?: unknown } | null;
        const key = createHash('sha256')
          .update(JSON.stringify([b?.seed, b?.actions]))
          .digest('hex')
          .slice(0, 32);
        void replays()
          .replay(ip, body, `off-${randomUUID().slice(0, 8)}`)
          .then((o) => {
            if (o.kind === 'busy' || o.kind === 'unavailable') {
              securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'offline_replay_queue' }, 'INFO');
              res.setHeader('Retry-After', '30');
              return json(res, 503, { error: 'busy' });
            }
            if (o.kind === 'timeout') {
              securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'offline_result_timeout' }, 'INFO');
              return json(res, 400, { error: 'replay_timeout' });
            }
            const r = o.check;
            if (!r.ok) {
              securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: `offline_result_${r.reason}` }, 'INFO');
              return json(res, r.status, { error: r.reason });
            }
            // checked like any other, then counted once
            if (offlineSeen.has(key)) return json(res, 202, { ok: true, duplicate: true });
            offlineSeen.add(key);
            if (offlineSeen.size > OFFLINE_SEEN_MAX) offlineSeen.delete(offlineSeen.values().next().value!);
            opts.analytics?.recordMatch(r.record);
            return json(res, 202, { ok: true });
          })
          .catch(() => json(res, 500, { error: 'internal' }));
      });
    }
    if (path === '/api/matches') return json(res, 200, manager.list());
    if (path === '/api/client-errors') return clientErrors(req, res);
    if (path === '/api/reports' && req.method === 'POST') {
      if (!opts.reports) return json(res, 404, { error: 'not found' });
      return fileReport(req, res);
    }
    const pub = path.match(/^\/api\/report-files\/([0-9a-f]{32})\/(screenshot|replay|attachment\/\d)$/);
    if (pub) return publicReportFile(req, res, pub[1], pub[2]);
    if (path.startsWith('/api/report-files/')) return json(res, 404, { error: 'not found' });
    if (path === '/api/reports' || path.startsWith('/api/reports/')) return reportsAdmin(req, res, path);
    const replay = path.match(/^\/api\/matches\/([A-Za-z0-9-]{1,64})\/replay$/);
    if (replay) {
      const ip = ipOf(req);
      const miss = !manager.matches.has(replay[1]);
      // ids are 24 bits (they double as invite codes), so guessing is made impractical by throttling it, misses hardest
      if (!replaysByIp.hit(ip) || (miss && !replayMissesByIp.hit(ip))) {
        securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'replay' });
        return json(res, 429, { error: 'Too many requests' });
      }
      if (miss) return json(res, 404, { error: english(m('server.no-such-match')), msg: m('server.no-such-match') });
      try {
        res.setHeader('Content-Disposition', `attachment; filename="wizwar-replay-${replay[1]}.json"`);
        const body = manager.replayFor(replay[1]);
        event(EVT.replayDownloaded, { [ATTR.matchId]: replay[1], 'wizwar.match.actions': body.actions?.length ?? 0 });
        return json(res, 200, body);
      } catch (e) {
        res.removeHeader('Content-Disposition');
        return json(res, 409, { error: (e as Error).message });
      }
    }
    if (path.startsWith('/assets/')) {
      if (serveFile(req, res, ASSETS_DIR, path.slice('/assets/'.length), versioned)) return;
      if (serveFile(req, res, PRIVATE_ASSETS_DIR, path.slice('/assets/'.length), versioned)) return;
      res.writeHead(404).end('not found');
      return;
    }
    if (siteEnv && path === '/robots.txt') return void res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-cache' }).end('User-agent: *\nDisallow: /\n');
    const isIndex = path === '/' || path === '/index.html';
    if (!isIndex && serveFile(req, res, clientDir, path.slice(1))) return;
    // a missing build file is a 404, never the app shell under a file URL (the SPA fallback is for route-like paths)
    if (!isIndex && (path.startsWith('/static/') || /\.(?:m?js|css|map|png|jpe?g|webp|svg|woff2?|ico|json|webmanifest|txt|xml|wasm)$/i.test(path)))
      return void res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('not found');
    if (siteEnv && existsSync(join(clientDir, 'index.html'))) {
      const origin = (opts.publicUrl ?? env.PUBLIC_URL ?? allowlist[0] ?? '').replace(/\/$/, '');
      const html = envIndexHtml(readFileSync(join(clientDir, 'index.html'), 'utf8'), siteEnv, origin);
      return void res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }).end(html);
    }
    if (serveFile(req, res, clientDir, 'index.html')) return;
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('Wiz-War server running. Build the client with `npm run build`, or run `npm run dev` for development.');
  };

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    withHeaders(res, req.headers.host);
    if (siteEnv) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return json(res, 400, { error: 'Bad path' });
    }
    const method = req.method ?? 'GET';
    const route = routeOf(path);
    const start = performance.now();
    // probes and scrapes (most of all requests) get no trace; the request-duration metric still counts them (wiz-war-h9e)
    const span = UNTRACED.has(route)
      ? trace.wrapSpanContext(INVALID_SPAN_CONTEXT)
      : tracer().startSpan(
          `${method} ${route}`,
          { kind: SpanKind.SERVER, attributes: { [ATTR_HTTP_REQUEST_METHOD]: method, [ATTR_HTTP_ROUTE]: route, [ATTR_URL_PATH]: route === '/*' || route === '/assets/*' ? path : route } },
          extractContext(req.headers as Record<string, unknown>),
        );
    res.on('close', () => {
      const status = res.statusCode;
      span.setAttribute(ATTR_HTTP_RESPONSE_STATUS_CODE, status);
      if (status >= 500) failSpan(span, Object.assign(new Error(`HTTP ${status}`), { name: String(status) }));
      span.end();
      metrics().httpDuration.record(since(start), { [ATTR_HTTP_REQUEST_METHOD]: method, [ATTR_HTTP_ROUTE]: route, [ATTR_HTTP_RESPONSE_STATUS_CODE]: status });
    });
    context.with(trace.setSpan(context.active(), span), () => {
      try {
        handle(req, res, path, url.searchParams.has('v'), url.searchParams.get('deep') === '1');
      } catch (e) {
        failSpan(span, e);
        metrics().errors.add(1, { [ATTR_ERROR_TYPE]: (e as Error)?.name ?? 'Error' });
        log('ERROR', 'Unhandled error handling HTTP request', {
          [ATTR_HTTP_ROUTE]: route,
          [ATTR_EXCEPTION_TYPE]: (e as Error)?.name ?? 'Error',
          [ATTR_EXCEPTION_MESSAGE]: String((e as Error)?.message ?? e),
        });
        if (!res.headersSent) json(res, 500, { error: 'Internal error' });
      }
    });
  });

  const wss = new WebSocketServer({
    server: http,
    path: '/ws',
    maxPayload: limits.maxPayload,
    // state broadcasts are 10-20 KB of JSON that deflate 6-7x; on a phone the reply half of click-to-board is
    // mostly moving those bytes (wiz-war-j2g). maxPayload still caps the inflated size of what clients send.
    perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 3 }, concurrencyLimit: 4 },
    verifyClient: (info, cb) => {
      const ip = ipOf(info.req);
      if (!originAllowed(info.origin || undefined, info.req.headers.host, allowlist)) {
        securityEvent('origin_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR_URL_PATH]: '/ws' });
        return cb(false, 403, 'Origin not allowed');
      }
      if ((connectionsByIp.get(ip) ?? 0) >= limits.connectionsPerIp) {
        securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'connections_per_ip' });
        return cb(false, 429, 'Too many connections');
      }
      cb(true);
    },
  });
  metrics(); // create the instruments now so a scrape before any traffic lists them
  const unobserve = observeServer(() => {
    const matchesByStatus: Record<string, number> = {};
    for (const x of manager.matches.values()) matchesByStatus[x.status] = (matchesByStatus[x.status] ?? 0) + 1;
    return {
      openSockets: wss.clients.size,
      guestsOnline: sockets.size,
      matchesByStatus,
      aiPool: aiPool?.load,
      offlineReplay: replayPool?.load,
      restore: manager.restoreOutcome,
      ...(opts.packs ? { packs: opts.packs.stats() } : {}),
    };
  });
  const alive = new WeakMap<WebSocket, boolean>();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, limits.heartbeatMs);
  heartbeat.unref();

  wss.on('connection', (ws, req) => {
    const ip = ipOf(req);
    connectionsByIp.set(ip, (connectionsByIp.get(ip) ?? 0) + 1);
    const openedAt = performance.now();
    event(EVT.connectionOpen, { [ATTR_NETWORK_PROTOCOL_NAME]: 'websocket' });
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    // e.g. oversized frames: ws closes the socket itself; just don't crash the process
    ws.on('error', (err) => log('WARN', `WebSocket error: ${err.message}`, { [ATTR_CLIENT_ADDRESS]: ip, [ATTR_ERROR_TYPE]: err.name }));
    const bucket = new TokenBucket(limits.msgRate, limits.msgBurst);
    let dropped = 0;
    let guestId: string | null = null;
    const reply = (msg: ServerMessage) => ws.send(JSON.stringify(msg));
    ws.on('message', (raw) => {
      if (!bucket.take()) {
        dropped++;
        if (dropped === 1 || dropped % 20 === 0) reply(errorMsg(m('server.slow-down')));
        if (dropped === 1) securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'messages', ...(guestId ? { [ATTR.guestId]: guestId } : {}) });
        if (dropped >= limits.maxDropped && ws.readyState === ws.OPEN) {
          securityEvent('connection_closed', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'rate_limit', ...(guestId ? { [ATTR.guestId]: guestId } : {}) });
          ws.close(1008, 'Rate limit exceeded');
        }
        return;
      }
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'bad_json' });
        return reply(errorMsg(m('server.bad-message')));
      }
      const type = msg && typeof msg === 'object' && typeof msg.t === 'string' && MESSAGE_TYPES.has(msg.t) ? msg.t : 'unknown';
      const start = performance.now();
      const span = tracer().startSpan(
        `ws ${type}`,
        {
          kind: SpanKind.SERVER,
          attributes: {
            [ATTR_NETWORK_PROTOCOL_NAME]: 'websocket',
            [ATTR.messageType]: type,
            [ATTR_CLIENT_ADDRESS]: ip,
            ...(msg && typeof msg.matchId === 'string' ? { [ATTR.matchId]: msg.matchId.slice(0, 64) } : {}),
          },
        },
        extractContext(msg && typeof msg === 'object' ? msg : null),
      );
      context.with(trace.setSpan(context.active(), span), () => {
        try {
          if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') {
            securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'bad_message' });
            return reply(errorMsg(m('server.bad-message')));
          }
          // the schema (engine/src/protocol.ts) after the auth gate, so unauthenticated messages are still reported as such
          const misfit = () => {
            if (!MESSAGE_TYPES.has(msg.t) || !checkClientMessage(msg)) return false;
            securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'bad_shape', [ATTR.messageType]: msg.t });
            reply(errorMsg(m('server.bad-message')));
            return true;
          };
          if (msg.t === 'auth') {
            if (misfit()) return;
            if (!clientProtocolOk(msg.protocol)) {
              const why = m('server.reload-for-update');
              return reply({ t: 'reload', protocol: PROTOCOL_VERSION, message: english(why), msg: why });
            }
            const token = typeof msg.token === 'string' && msg.token.length <= 64 ? msg.token : undefined;
            const known = token ? manager.hasToken(token) : false;
            if (!known && !newGuests.hit(ip)) {
              securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'new_guests' });
              return reply(errorMsg(m('server.too-many-new-players-from-your-address-t')));
            }
            const { guest: g, status } = manager.authenticate(token, cleanName(msg.name));
            g.protocol = typeof msg.protocol === 'number' && Number.isInteger(msg.protocol) ? msg.protocol : 1;
            opts.analytics?.noteGuest(g.id, geoFromHeaders(req.headers));
            // never log the token itself
            if (status === 'unknown' || status === 'expired') securityEvent('auth_failed', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: `token_${status}`, [ATTR.guestId]: g.id }, 'INFO');
            else if (status === 'rotated') securityEvent('token_rotated', { [ATTR.guestId]: g.id }, 'INFO');
            if (status === 'ok' || status === 'rotated') metrics().reconnects.add(1);
            const returning = status === 'ok' || status === 'rotated';
            event(returning ? EVT.connectionReconnect : EVT.connectionAuthenticated, { 'wizwar.guest.hash': guestHash(g.id), 'wizwar.auth.status': status, 'wizwar.guest.in_match': !!g.matchId });
            if (guestId && guestId !== g.id) {
              // this socket now speaks for another guest: the first one is offline if this was its last socket
              const prev = sockets.get(guestId);
              prev?.delete(ws);
              if (prev && prev.size === 0) {
                sockets.delete(guestId);
                manager.disconnect(guestId);
              }
            }
            guestId = g.id;
            if (!sockets.has(g.id)) sockets.set(g.id, new Set());
            sockets.get(g.id)!.add(ws);
            manager.greet(g);
            return;
          }
          if (!guestId) {
            securityEvent('auth_failed', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'unauthenticated', [ATTR.messageType]: msg.t.slice(0, 32) });
            return reply(errorMsg(m('server.authenticate-first')));
          }
          if (misfit()) return;
          switch (msg.t) {
            case 'create':
              if (!createsByIp.hit(ip) || !createsByGuest.hit(guestId)) {
                securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.guestId]: guestId, [ATTR.limit]: 'match_creates' });
                return reply(errorMsg(m('server.creating-matches-too-fast')));
              }
              dispatch(manager, guestId, msg, ip);
              return;
            default:
              if (!dispatch(manager, guestId, msg)) reply(errorMsg(m('server.unknown-message', { t: String(msg.t) })));
          }
        } catch (e: any) {
          if (e instanceof ValidationError)
            securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.guestId]: guestId ?? '', [ATTR.messageType]: msg.t.slice(0, 32), [ATTR.reason]: e.message.slice(0, 80) });
          else if (e instanceof RuleError && /^server\.too-many-ai-matches/.test(e.msg?.key ?? ''))
            securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.guestId]: guestId ?? '', [ATTR.limit]: 'ai_matches' });
          failSpan(span, e, isUserError(e));
          if (e instanceof RuleError || e instanceof ValidationError) reply({ t: 'error', message: e.message, ...((e as RuleError).msg ? { msg: (e as RuleError).msg } : {}) });
          else {
            metrics().errors.add(1, { [ATTR_ERROR_TYPE]: e?.name ?? 'Error' });
            log(
              'ERROR',
              'Unhandled error handling message',
              {
                [ATTR.messageType]: String(msg.t).slice(0, 32),
                [ATTR_EXCEPTION_TYPE]: e?.name ?? 'Error',
                [ATTR_EXCEPTION_MESSAGE]: String(e?.message ?? e),
                [ATTR_EXCEPTION_STACKTRACE]: String(e?.stack ?? ''),
                ...(guestId ? { 'wizwar.guest.hash': guestHash(guestId) } : {}),
                ...(msg && typeof msg.matchId === 'string' ? { [ATTR.matchId]: msg.matchId.slice(0, 64) } : {}),
              },
              EVT.matchError,
            );
            reply(errorMsg(m('server.something-went-wrong')));
          }
        } finally {
          if (guestId) span.setAttribute(ATTR.guestId, guestId);
          span.end();
          metrics().messageDuration.record(since(start), { [ATTR.messageType]: type });
        }
      });
    });
    ws.on('close', (code) => {
      const reason = closeCategory(code);
      event(EVT.connectionClosed, {
        'websocket.close.code': code,
        'wizwar.close.reason': reason,
        'wizwar.connection.duration': Math.round((performance.now() - openedAt) / 1000),
        'wizwar.authenticated': !!guestId,
        ...(guestId ? { 'wizwar.guest.hash': guestHash(guestId) } : {}),
      });
      metrics().connectionCloses.add(1, { 'wizwar.close.reason': reason });
      const n = (connectionsByIp.get(ip) ?? 1) - 1;
      if (n <= 0) connectionsByIp.delete(ip);
      else connectionsByIp.set(ip, n);
      if (!guestId) return;
      const set = sockets.get(guestId);
      set?.delete(ws);
      if (!set || set.size === 0) {
        sockets.delete(guestId);
        manager.disconnect(guestId);
      }
    });
  });

  return new Promise<{ port: number; version: string; close: () => Promise<void>; manager: MatchManager }>((ok) => {
    http.listen(port, () => {
      const addr = http.address();
      const actual = typeof addr === 'object' && addr ? addr.port : port;
      ok({
        port: actual,
        version,
        manager,
        close: () =>
          new Promise<void>((done) => {
            for (const c of wss.clients) c.terminate();
            clearInterval(heartbeat);
            stopRetention?.();
            unobserve();
            wss.close();
            manager.shutdown();
            void aiPool?.close();
            void replayPool?.close();
            http.close(() => done());
            http.closeAllConnections();
          }),
      });
    });
  });
}

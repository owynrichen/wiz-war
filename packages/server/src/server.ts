import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { getVersion } from '../../../scripts/version.mjs';
import { MatchManager, type ServerMessage } from './match.js';
import type { MatchStore } from './store.js';
import { english, m, RuleError, type Msg } from '@wizwar/engine';

/** An error reply: English `message` plus `msg` for the player's language. */
const errorMsg = (x: Msg) => ({ t: 'error' as const, message: english(x), msg: x });
import { cleanName, originAllowed, SECURITY_HEADERS, TokenBucket, validateAction, ValidationError, WindowCounter } from './security.js';
import { ATTR_CLIENT_ADDRESS, ATTR_ERROR_TYPE, ATTR_EXCEPTION_MESSAGE, ATTR_EXCEPTION_STACKTRACE, ATTR_EXCEPTION_TYPE, ATTR_URL_PATH } from '@opentelemetry/semantic-conventions';
import { ATTR, log, securityEvent } from './telemetry.js';
import { clientErrorAttributes } from './clientErrors.js';

const here = fileURLToPath(new URL('.', import.meta.url));
export const REPO_ROOT = resolve(here, '../../..');
const ASSETS_DIR = join(REPO_ROOT, 'assets');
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
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function withHeaders(res: ServerResponse) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
}

function serveFile(res: ServerResponse, root: string, rel: string): boolean {
  const file = normalize(join(root, rel));
  if (!file.startsWith(root + sep) && file !== root) return false;
  if (!existsSync(file) || !statSync(file).isFile()) return false;
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': root === ASSETS_DIR ? 'public, max-age=86400' : 'no-cache',
  });
  createReadStream(file).pipe(res);
  return true;
}

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

interface ClientMessage {
  t: string;
  [k: string]: any;
}

export interface ServerOptions {
  /** persistence; omit for an in-memory server */
  store?: MatchStore;
  /** extra allowed WebSocket origins (default: same host only) */
  allowedOrigins?: string[];
  /** trust X-Forwarded-For for client IPs (behind a reverse proxy) */
  trustProxy?: boolean;
  limits?: Partial<Limits>;
  /** override the reported version (default: derived from git, or APP_VERSION) */
  version?: string;
  /** directory of the built client (default: packages/client/dist) */
  clientDir?: string;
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
}

export const DEFAULT_LIMITS: Limits = {
  maxPayload: 16 * 1024,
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
};

const MAX_CLIENT_ERROR_BYTES = 8 * 1024;

export function startServer(port = Number(process.env.PORT ?? 3000), opts: ServerOptions = {}) {
  const sockets = new Map<string, Set<WebSocket>>();
  const send = (guestId: string, msg: ServerMessage) => {
    const data = JSON.stringify(msg);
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
  const manager = new MatchManager({
    send,
    aiDelay: Number(process.env.AI_DELAY ?? 600),
    store: opts.store,
    version,
    clientVersion,
    aiMatchesPerGuest: limits.aiMatchesPerGuest,
    aiMatchesPerIp: limits.aiMatchesPerIp,
  });

  const allowlist = opts.allowedOrigins ?? (process.env.ALLOWED_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === '1';
  const ipOf = (req: IncomingMessage) => {
    const fwd = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
    return fwd || req.socket.remoteAddress || 'unknown';
  };
  const connectionsByIp = new Map<string, number>();
  const newGuests = new WindowCounter(limits.newGuestsPerMinute, 60_000);
  const createsByIp = new WindowCounter(limits.matchCreatesPerMinute, 60_000);
  const createsByGuest = new WindowCounter(limits.matchCreatesPerMinute, 60_000);
  const clientErrorsByIp = new WindowCounter(limits.clientErrorsPerMinute, 60_000);
  const clientErrorsTotal = new WindowCounter(limits.clientErrorsTotalPerMinute, 60_000);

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
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_CLIENT_ERROR_BYTES) {
        securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'client_error_too_large' });
        json(res, 413, { error: 'Too large' });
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
      const attrs = clientErrorAttributes(body);
      if (!attrs) {
        securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'client_error_malformed' });
        return json(res, 400, { error: 'Bad report' });
      }
      log('ERROR', 'client error', attrs, 'wizwar.client.error');
      res.writeHead(204).end();
    });
  };

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    withHeaders(res);
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    if (path === '/api/health') return json(res, 200, { ok: true, version });
    if (path === '/api/version') return json(res, 200, { version, client: clientVersion() });
    if (path === '/api/matches') return json(res, 200, manager.list());
    if (path === '/api/client-errors') return clientErrors(req, res);
    const replay = path.match(/^\/api\/matches\/([A-Za-z0-9-]{1,64})\/replay$/);
    if (replay) {
      if (!manager.matches.has(replay[1])) return json(res, 404, { error: english(m('server.no-such-match')), msg: m('server.no-such-match') });
      try {
        res.setHeader('Content-Disposition', `attachment; filename="wizwar-replay-${replay[1]}.json"`);
        return json(res, 200, manager.replayFor(replay[1]));
      } catch (e) {
        res.removeHeader('Content-Disposition');
        return json(res, 409, { error: (e as Error).message });
      }
    }
    if (path.startsWith('/assets/')) {
      if (serveFile(res, ASSETS_DIR, path.slice('/assets/'.length))) return;
      res.writeHead(404).end('not found');
      return;
    }
    if (path !== '/' && serveFile(res, clientDir, path.slice(1))) return;
    if (serveFile(res, clientDir, 'index.html')) return;
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('Wiz-War server running. Build the client with `npm run build`, or run `npm run dev` for development.');
  });

  const wss = new WebSocketServer({
    server: http,
    path: '/ws',
    maxPayload: limits.maxPayload,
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
      try {
        if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') {
          securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: 'bad_message' });
          return reply(errorMsg(m('server.bad-message')));
        }
        if (msg.t === 'auth') {
          const token = typeof msg.token === 'string' && msg.token.length <= 64 ? msg.token : undefined;
          const known = token ? manager.hasToken(token) : false;
          if (!known && !newGuests.hit(ip)) {
            securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.limit]: 'new_guests' });
            return reply(errorMsg(m('server.too-many-new-players-from-your-address-t')));
          }
          const { guest: g, status } = manager.authenticate(token, cleanName(msg.name));
          // never log the token itself
          if (status === 'unknown' || status === 'expired') securityEvent('auth_failed', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.reason]: `token_${status}`, [ATTR.guestId]: g.id }, 'INFO');
          else if (status === 'rotated') securityEvent('token_rotated', { [ATTR.guestId]: g.id }, 'INFO');
          if (guestId && guestId !== g.id) sockets.get(guestId)?.delete(ws);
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
        switch (msg.t) {
          case 'create':
            if (!createsByIp.hit(ip) || !createsByGuest.hit(guestId)) {
              securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.guestId]: guestId, [ATTR.limit]: 'match_creates' });
              return reply(errorMsg(m('server.creating-matches-too-fast')));
            }
            manager.create(guestId!, typeof msg.settings === 'object' && msg.settings ? msg.settings : {}, ip);
            return;
          case 'join':
            manager.join(guestId!, String(msg.matchId));
            return;
          case 'leave':
            manager.leave(guestId!);
            return;
          case 'configure':
            manager.configure(guestId!, String(msg.matchId), typeof msg.patch === 'object' && msg.patch ? msg.patch : {});
            return;
          case 'start':
            manager.start(guestId!, String(msg.matchId));
            return;
          case 'action':
            manager.action(guestId!, String(msg.matchId), validateAction(msg.action) as any);
            return;
          case 'rename':
            manager.rename(guestId!, cleanName(msg.name) ?? '');
            return;
          case 'look':
            manager.setLook(guestId!, msg.look);
            return;
          case 'lang':
            manager.setLang(guestId!, msg.lang);
            return;
          default:
            reply(errorMsg(m('server.unknown-message', { t: String(msg.t) })));
        }
      } catch (e: any) {
        if (e instanceof ValidationError) securityEvent('input_rejected', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.guestId]: guestId ?? '', [ATTR.messageType]: msg.t.slice(0, 32), [ATTR.reason]: e.message.slice(0, 80) });
        else if (e instanceof RuleError && /^server\.too-many-ai-matches/.test(e.msg?.key ?? '')) securityEvent('rate_limited', { [ATTR_CLIENT_ADDRESS]: ip, [ATTR.guestId]: guestId ?? '', [ATTR.limit]: 'ai_matches' });
        if (e instanceof RuleError || e instanceof ValidationError) reply({ t: 'error', message: e.message, ...((e as RuleError).msg ? { msg: (e as RuleError).msg } : {}) });
        else {
          log('ERROR', 'Unhandled error handling message', {
            [ATTR.messageType]: String(msg.t).slice(0, 32),
            [ATTR_EXCEPTION_TYPE]: e?.name ?? 'Error',
            [ATTR_EXCEPTION_MESSAGE]: String(e?.message ?? e),
            [ATTR_EXCEPTION_STACKTRACE]: String(e?.stack ?? ''),
            ...(guestId ? { [ATTR.guestId]: guestId } : {}),
          });
          reply(errorMsg(m('server.something-went-wrong')));
        }
      }
    });
    ws.on('close', () => {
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
            wss.close();
            manager.shutdown();
            http.close(() => done());
            http.closeAllConnections();
          }),
      });
    });
  });
}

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
}

export const DEFAULT_LIMITS: Limits = {
  maxPayload: 16 * 1024,
  msgRate: 20,
  msgBurst: 40,
  maxDropped: 100,
  connectionsPerIp: 20,
  newGuestsPerMinute: 10,
  heartbeatMs: 30_000,
};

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
  const manager = new MatchManager({ send, aiDelay: Number(process.env.AI_DELAY ?? 600), store: opts.store, version, clientVersion });

  const limits: Limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const allowlist = opts.allowedOrigins ?? (process.env.ALLOWED_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === '1';
  const ipOf = (req: IncomingMessage) => {
    const fwd = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
    return fwd || req.socket.remoteAddress || 'unknown';
  };
  const connectionsByIp = new Map<string, number>();
  const newGuests = new WindowCounter(limits.newGuestsPerMinute, 60_000);

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    withHeaders(res);
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    if (path === '/api/health') return json(res, 200, { ok: true, version });
    if (path === '/api/version') return json(res, 200, { version, client: clientVersion() });
    if (path === '/api/matches') return json(res, 200, manager.list());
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
      if (!originAllowed(info.origin || undefined, info.req.headers.host, allowlist)) return cb(false, 403, 'Origin not allowed');
      if ((connectionsByIp.get(ipOf(info.req)) ?? 0) >= limits.connectionsPerIp) return cb(false, 429, 'Too many connections');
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
    ws.on('error', (err) => console.warn(`WebSocket error from ${ip}: ${err.message}`));
    const bucket = new TokenBucket(limits.msgRate, limits.msgBurst);
    let dropped = 0;
    let guestId: string | null = null;
    const reply = (msg: ServerMessage) => ws.send(JSON.stringify(msg));
    ws.on('message', (raw) => {
      if (!bucket.take()) {
        dropped++;
        if (dropped === 1 || dropped % 20 === 0) reply(errorMsg(m('server.slow-down')));
        if (dropped >= limits.maxDropped) ws.close(1008, 'Rate limit exceeded');
        return;
      }
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return reply(errorMsg(m('server.bad-message')));
      }
      try {
        if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return reply(errorMsg(m('server.bad-message')));
        if (msg.t === 'auth') {
          const token = typeof msg.token === 'string' && msg.token.length <= 64 ? msg.token : undefined;
          const known = token ? manager.hasToken(token) : false;
          if (!known && !newGuests.hit(ip)) return reply(errorMsg(m('server.too-many-new-players-from-your-address-t')));
          const g = manager.resolveGuest(token, cleanName(msg.name));
          if (guestId && guestId !== g.id) sockets.get(guestId)?.delete(ws);
          guestId = g.id;
          if (!sockets.has(g.id)) sockets.set(g.id, new Set());
          sockets.get(g.id)!.add(ws);
          manager.greet(g);
          return;
        }
        if (!guestId) return reply(errorMsg(m('server.authenticate-first')));
        switch (msg.t) {
          case 'create':
            manager.create(guestId!, typeof msg.settings === 'object' && msg.settings ? msg.settings : {});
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
        if (e instanceof RuleError || e instanceof ValidationError) reply({ t: 'error', message: e.message, ...((e as RuleError).msg ? { msg: (e as RuleError).msg } : {}) });
        else {
          console.error('Unhandled error handling message', msg.t, e);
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

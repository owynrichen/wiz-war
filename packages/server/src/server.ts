import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { MatchManager, type ServerMessage } from './match.js';
import type { MatchStore } from './store.js';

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
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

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
}

export function startServer(port = Number(process.env.PORT ?? 3000), opts: ServerOptions = {}) {
  const sockets = new Map<string, Set<WebSocket>>();
  const send = (guestId: string, msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const ws of sockets.get(guestId) ?? []) if (ws.readyState === ws.OPEN) ws.send(data);
  };
  const manager = new MatchManager({ send, aiDelay: Number(process.env.AI_DELAY ?? 600), store: opts.store });

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    if (path === '/api/health') return json(res, 200, { ok: true });
    if (path === '/api/matches') return json(res, 200, manager.list());
    if (path.startsWith('/assets/')) {
      if (serveFile(res, ASSETS_DIR, path.slice('/assets/'.length))) return;
      res.writeHead(404).end('not found');
      return;
    }
    if (path !== '/' && serveFile(res, CLIENT_DIR, path.slice(1))) return;
    if (serveFile(res, CLIENT_DIR, 'index.html')) return;
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('Wiz-War server running. Build the client with `npm run build`, or run `npm run dev` for development.');
  });

  const wss = new WebSocketServer({ server: http, path: '/ws' });
  wss.on('connection', (ws) => {
    let guestId: string | null = null;
    const reply = (msg: ServerMessage) => ws.send(JSON.stringify(msg));
    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return reply({ t: 'error', message: 'Bad message' });
      }
      try {
        if (msg.t === 'auth') {
          const g = manager.resolveGuest(msg.token ? String(msg.token) : undefined, msg.name ? String(msg.name) : undefined);
          if (guestId && guestId !== g.id) sockets.get(guestId)?.delete(ws);
          guestId = g.id;
          if (!sockets.has(g.id)) sockets.set(g.id, new Set());
          sockets.get(g.id)!.add(ws);
          manager.greet(g);
          return;
        }
        if (!guestId) return reply({ t: 'error', message: 'Authenticate first' });
        switch (msg.t) {
          case 'create':
            manager.create(guestId!, msg.settings ?? {});
            return;
          case 'join':
            manager.join(guestId!, String(msg.matchId));
            return;
          case 'leave':
            manager.leave(guestId!);
            return;
          case 'configure':
            manager.configure(guestId!, String(msg.matchId), msg.patch ?? {});
            return;
          case 'start':
            manager.start(guestId!, String(msg.matchId));
            return;
          case 'action':
            manager.action(guestId!, String(msg.matchId), msg.action);
            return;
          case 'rename':
            manager.rename(guestId!, String(msg.name ?? ''));
            return;
          default:
            reply({ t: 'error', message: `Unknown message ${msg.t}` });
        }
      } catch (e: any) {
        reply({ t: 'error', message: e?.message ?? String(e) });
      }
    });
    ws.on('close', () => {
      if (!guestId) return;
      const set = sockets.get(guestId);
      set?.delete(ws);
      if (!set || set.size === 0) {
        sockets.delete(guestId);
        manager.disconnect(guestId);
      }
    });
  });

  return new Promise<{ port: number; close: () => Promise<void>; manager: MatchManager }>((ok) => {
    http.listen(port, () => {
      const addr = http.address();
      const actual = typeof addr === 'object' && addr ? addr.port : port;
      ok({
        port: actual,
        manager,
        close: () =>
          new Promise<void>((done) => {
            for (const c of wss.clients) c.terminate();
            wss.close();
            manager.shutdown();
            http.close(() => done());
            http.closeAllConnections();
          }),
      });
    });
  });
}

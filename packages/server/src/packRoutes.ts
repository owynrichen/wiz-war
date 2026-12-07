// HTTP routes for card packs (specs/012-card-creator phase 3, contracts/api.md). Same origin only for writes; the
// player is the guest of the Bearer token; moderators use the reports token (REPORTS_TOKEN).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { LIMITS, type CustomPack } from '@wizwar/engine';
import { event, guestHash } from './events.js';
import { CODE_RE, type PackStore } from './packs.js';
import type { ReportStore } from './reports.js';
import { WindowCounter } from './security.js';
import { metrics } from './metrics.js';

export interface PackRouteDeps {
  packs: PackStore;
  reports?: ReportStore;
  json: (res: ServerResponse, code: number, body: unknown) => void;
  readJson: (req: IncomingMessage, res: ServerResponse, ip: string, max: number, reason: string, done: (body: unknown) => void) => void;
  ipOf: (req: IncomingMessage) => string;
  originOk: (req: IncomingMessage) => boolean;
  guestOf: (req: IncomingMessage) => { id: string; name: string } | null;
  moderator: (req: IncomingMessage) => boolean;
  securityEvent: (name: string, attrs: Record<string, unknown>) => void;
  matchCards: (matchId: string) => unknown | null;
  now?: () => number;
}

export const PACK_LIMITS = {
  publishPerHourGuest: 10,
  publishPerDayGuest: 30,
  publishPerHourIp: 30,
  readsPerMinuteIp: 120,
  reportsPerHourGuest: 5,
};

const HOUR = 3_600_000;

/** Returns a handler: true when it answered the request. */
export function packRoutes(d: PackRouteDeps) {
  const now = d.now ?? Date.now;
  const pubHour = new WindowCounter(PACK_LIMITS.publishPerHourGuest, HOUR, now);
  const pubDay = new WindowCounter(PACK_LIMITS.publishPerDayGuest, 24 * HOUR, now);
  const pubIp = new WindowCounter(PACK_LIMITS.publishPerHourIp, HOUR, now);
  const reads = new WindowCounter(PACK_LIMITS.readsPerMinuteIp, 60_000, now);
  const reportsBy = new WindowCounter(PACK_LIMITS.reportsPerHourGuest, HOUR, now);
  const { json } = d;
  const limited = (res: ServerResponse, ip: string, limit: string) => {
    d.securityEvent('rate_limited', { 'client.address': ip, 'wizwar.limit': limit });
    json(res, 429, { error: 'Too many requests', key: 'tooMany' });
  };

  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    const ip = d.ipOf(req);
    const method = req.method ?? 'GET';
    const write = method !== 'GET';
    if (write && !d.originOk(req)) {
      d.securityEvent('origin_rejected', { 'client.address': ip, 'url.path': path });
      json(res, 403, { error: 'Origin not allowed' });
      return true;
    }

    // the cards of a match in the lobby or in play: the pre-join preview and every client's card table
    const mc = path.match(/^\/api\/matches\/([A-Za-z0-9-]{1,64})\/cards$/);
    if (mc && method === 'GET') {
      if (!reads.hit(ip)) return (limited(res, ip, 'pack_reads'), true);
      const c = d.matchCards(mc[1]);
      json(res, c ? 200 : 404, c ?? { error: 'not found' });
      return true;
    }

    if (path === '/api/packs' && method === 'POST') {
      const g = d.guestOf(req);
      if (!g) return (json(res, 401, { error: 'Sign in first', key: 'signIn' }), true);
      if (!pubIp.hit(ip) || !pubHour.hit(g.id) || !pubDay.hit(g.id)) return (limited(res, ip, 'pack_publish'), true);
      d.readJson(req, res, ip, LIMITS.packBytes + 4096, 'pack_too_large', (body) => {
        if (!body || typeof body !== 'object') return json(res, 400, { error: 'Bad pack', issues: [{ field: 'pack', key: 'notAPack' }] });
        const r = d.packs.publish(body as CustomPack, g.id, g.name);
        if (!r.ok) {
          d.securityEvent('input_rejected', { 'client.address': ip, 'wizwar.reason': 'pack_rejected', 'wizwar.pack.issues': r.issues.map((i) => i.key).join(',') });
          return json(res, 422, { error: 'Pack refused', issues: r.issues });
        }
        event('wizwar.pack.published', { 'wizwar.pack.code': r.code, 'wizwar.guest.hash': guestHash(g.id), 'wizwar.pack.cards': (body as CustomPack).cards.length });
        json(res, 200, r);
      });
      return true;
    }

    const one = path.match(/^\/api\/packs\/(WW-[0-9A-Z]{4}-[0-9A-Z]{4})(\/(restore|report))?$/i);
    if (one) {
      const code = one[1].toUpperCase();
      if (!CODE_RE.test(code)) return (json(res, 404, { error: 'not found' }), true);
      const action = one[3];
      if (!action && method === 'GET') {
        if (!reads.hit(ip)) return (limited(res, ip, 'pack_reads'), true);
        const p = d.packs.get(code);
        json(res, p ? 200 : 404, p ?? { error: 'not found', key: 'noPack' });
        return true;
      }
      const g = d.guestOf(req);
      if (!g) return (json(res, 401, { error: 'Sign in first', key: 'signIn' }), true);
      if (!action && method === 'DELETE') {
        const ok = d.packs.delete(code, 'author', g.id);
        if (ok) event('wizwar.pack.deleted', { 'wizwar.pack.code': code, 'wizwar.pack.by': 'author' });
        json(res, ok ? 204 : 404, ok ? null : { error: 'not found' });
        return true;
      }
      if (action === 'restore' && method === 'POST') {
        const ok = d.packs.restore(code, 'author', g.id);
        if (ok) event('wizwar.pack.restored', { 'wizwar.pack.code': code, 'wizwar.pack.by': 'author' });
        json(res, ok ? 204 : 404, ok ? null : { error: 'not found' });
        return true;
      }
      if (action === 'report' && method === 'POST') {
        if (!reportsBy.hit(g.id)) return (limited(res, ip, 'pack_reports'), true);
        d.readJson(req, res, ip, 4096, 'pack_report_too_large', (body) => {
          const b = (body ?? {}) as { reason?: unknown; comment?: unknown };
          const reason = ['offensive', 'spam', 'broken', 'other'].includes(String(b.reason)) ? String(b.reason) : null;
          if (!reason || !d.packs.record(code)) return json(res, 400, { error: 'Bad report' });
          const comment = typeof b.comment === 'string' ? b.comment.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 500) : '';
          d.packs.report(code);
          // into the problem-report store (the admin viewer), as category "pack"
          d.reports?.save({
            category: 'pack',
            description: `Card pack ${code} reported (${reason})${comment ? `: ${comment}` : ''}`,
            reporter: d.reports.reporter(g.id),
            client: { pack: code, reason },
            settings: {},
            logs: [],
            errors: [],
            frames: [],
            traces: [],
            serverLogs: [],
          });
          metrics().packReports.add(1, { 'wizwar.pack.reason': reason });
          metrics().problemReports.add(1, { 'wizwar.report.category': 'pack' });
          event('wizwar.pack.reported', { 'wizwar.pack.code': code, 'wizwar.pack.reason': reason, 'wizwar.guest.hash': guestHash(g.id) }, 'WARN');
          res.writeHead(204).end();
        });
        return true;
      }
      json(res, 405, { error: 'method not allowed' });
      return true;
    }

    // moderators (the reports token): the list, and hide / unhide / delete / restore / promote / unpromote
    if (path === '/api/admin/packs' || path.startsWith('/api/admin/packs/')) {
      if (!d.moderator(req)) return (json(res, 404, { error: 'not found' }), true);
      res.setHeader('Cache-Control', 'no-store');
      if (path === '/api/admin/packs' && method === 'GET') {
        json(
          res,
          200,
          d.packs.list().map(({ pack, guestHash: _g, log, ...r }) => ({ ...r, name: pack.name, cards: pack.cards.length, author: pack.author, lastAction: log[log.length - 1] })),
        );
        return true;
      }
      const full = path.match(/^\/api\/admin\/packs\/(WW-[0-9A-Z]{4}-[0-9A-Z]{4})$/);
      if (full && method === 'GET') {
        // everything about one pack, whatever its state: the cards to preview, the audit log
        const r = d.packs.record(full[1]);
        const { guestHash: _g, ...shown } = r ?? ({} as Record<string, unknown>);
        json(res, r ? 200 : 404, r ? shown : { error: 'not found' });
        return true;
      }
      const a = path.match(/^\/api\/admin\/packs\/(WW-[0-9A-Z]{4}-[0-9A-Z]{4})\/(hide|unhide|delete|restore|promote|unpromote)$/);
      if (!a || method !== 'POST') return (json(res, 404, { error: 'not found' }), true);
      d.readJson(req, res, ip, 2048, 'pack_admin_too_large', (body) => {
        const reason = typeof (body as { reason?: unknown })?.reason === 'string' ? (body as { reason: string }).reason : '';
        const [, code, op] = a;
        const p = d.packs;
        const ok =
          op === 'hide'
            ? p.hide(code, reason || 'moderator')
            : op === 'unhide'
              ? p.unhide(code)
              : op === 'delete'
                ? p.delete(code, 'moderator')
                : op === 'restore'
                  ? p.restore(code, 'moderator')
                  : p.promote(code, op === 'promote');
        if (ok) event('wizwar.pack.moderated', { 'wizwar.pack.code': code, 'wizwar.pack.action': op });
        json(res, ok ? 200 : 409, { ok });
      });
      return true;
    }
    return false;
  };
}

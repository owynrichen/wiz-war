// The pack store (specs/012-card-creator phase 3, contracts/api.md): published card packs under immutable share
// codes. One JSON file per pack in <dataDir>/packs (or memory, for tests). Deletes are soft and logged, restorable
// by the author or a moderator; moderators can hide and promote. Retention: 180 days after last use, unless a stored
// match (and so its replay) still uses the pack, or it is promoted.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTERPRETER, LIMITS, PACK_SCHEMA, packTextIssues, powerWarning, validatePack, type CustomIssue, type CustomPack } from '@wizwar/engine';

export const PACK_RETENTION_DAYS = 180;
/** Soft-deleted packs (by the retention job, the author or a moderator) are purged this long after the delete. */
export const PACK_PURGE_DAYS = 30;
const DAY = 86_400_000;
/** Crockford base32 without I, L, O, U */
const CODE_CHARS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export { CODE_RE } from '@wizwar/host';

export interface PackLogEntry {
  at: number;
  /** 'author', 'moderator' or 'system' */
  by: string;
  action: 'published' | 'deleted' | 'restored' | 'hidden' | 'unhidden' | 'promoted' | 'unpromoted' | 'reported' | 'expired';
  reason?: string;
}

export interface PackRecord {
  code: string;
  hash: string;
  pack: CustomPack;
  /** the author's guest, as a salted hash (never the id or token) */
  guestHash: string;
  createdAt: number;
  lastUsedAt: number;
  /** stored matches (and so replays) that use it: kept while any is */
  matches: string[];
  reports: number;
  hidden?: { at: number; reason: string };
  deleted?: { at: number; by: 'author' | 'moderator' | 'system' };
  promoted?: { at: number };
  log: PackLogEntry[];
}

/** What anyone may see of a pack (no guest hash, no log). */
export interface PublicPack extends CustomPack {
  code: string;
  author: { name: string; aid: string };
  createdAt: number;
  /** cards whose power is outside the base game's band */
  warnings: { cardId: string; level: 'strong' | 'weak' }[];
}

export type PublishResult = { ok: true; code: string; hash: string; author: { name: string; aid: string } } | { ok: false; issues: CustomIssue[] };

/** Total size of all stored packs; new packs are refused past it (until the purge frees room). */
export const PACK_STORE_MAX_BYTES = 50 * 1024 * 1024;

export interface PackStoreOptions {
  now?: () => number;
  retentionDays?: number;
  /** days a soft-deleted pack is kept before it is purged (default PACK_PURGE_DAYS) */
  purgeDays?: number;
  /** secret for author ids (default: a random one kept in the store's directory) */
  secret?: string;
  /** cap on the bytes of all stored packs (default PACK_STORE_MAX_BYTES) */
  maxTotalBytes?: number;
}

/** Canonical JSON (sorted keys): the same pack always hashes the same. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

/** The pack as published: only the fields of the format (an author or code sent by the client is dropped). */
export function cleanPack(p: CustomPack): CustomPack {
  return { schema: PACK_SCHEMA, interpreter: p.interpreter ?? INTERPRETER, name: typeof p.name === 'string' ? p.name.trim() : p.name, description: p.description ?? '', look: p.look, cards: p.cards };
}

/**
 * The automatic retention job (phase 5): sweeps at start and then every `everyMs` (default 6 hours), in the server
 * process (one replica; the store is a directory on its volume). Returns the stop function.
 */
export function startPackRetention(packs: PackStore, matchExists: (id: string) => boolean, report: (r: { expired: string[]; purged: string[] }) => void, everyMs = 6 * 3_600_000) {
  const run = () => {
    try {
      report(packs.sweep(matchExists));
    } catch {
      // a failed sweep is retried at the next run
    }
  };
  run();
  const h = setInterval(run, everyMs);
  h.unref?.();
  return () => clearInterval(h);
}

export class PackStore {
  private recs = new Map<string, PackRecord>();
  private byHash = new Map<string, string>();
  private dir: string | null;
  private now: () => number;
  private retentionMs: number;
  private purgeMs: number;
  private sizes = new Map<string, number>();
  private secret: string;
  private maxTotalBytes: number;

  constructor(dataDir: string | null, o: PackStoreOptions = {}) {
    this.now = o.now ?? Date.now;
    this.maxTotalBytes = o.maxTotalBytes ?? PACK_STORE_MAX_BYTES;
    this.retentionMs = (o.retentionDays ?? PACK_RETENTION_DAYS) * DAY;
    this.purgeMs = (o.purgeDays ?? PACK_PURGE_DAYS) * DAY;
    this.dir = dataDir ? join(dataDir, 'packs') : null;
    if (this.dir) {
      mkdirSync(this.dir, { recursive: true });
      const sf = join(this.dir, '.secret');
      if (!o.secret && !existsSync(sf)) writeFileSync(sf, randomBytes(24).toString('hex'), { mode: 0o600 });
      this.secret = o.secret ?? readFileSync(sf, 'utf8').trim();
      for (const f of readdirSync(this.dir).filter((x) => /^WW-.*\.json$/.test(x))) {
        try {
          const raw = readFileSync(join(this.dir, f), 'utf8');
          const r = JSON.parse(raw) as PackRecord;
          this.recs.set(r.code, r);
          this.sizes.set(r.code, Buffer.byteLength(raw));
          this.byHash.set(r.hash, r.code);
        } catch {
          // a damaged file stays on disk for a look; it just isn't served
        }
      }
    } else this.secret = o.secret ?? randomBytes(24).toString('hex');
  }

  /** The author's public pseudonym: stable per guest, unlinkable to the guest id without the secret. */
  authorId(guestId: string) {
    return createHmac('sha256', this.secret).update(guestId).digest('hex').slice(0, 10);
  }

  private guestHash(guestId: string) {
    return createHash('sha256').update(this.secret).update('g:').update(guestId).digest('hex').slice(0, 16);
  }

  private save(r: PackRecord) {
    this.recs.set(r.code, r);
    this.byHash.set(r.hash, r.code);
    const body = JSON.stringify(r);
    this.sizes.set(r.code, Buffer.byteLength(body));
    if (!this.dir) return;
    const f = join(this.dir, `${r.code}.json`);
    writeFileSync(`${f}.tmp`, body);
    renameSync(`${f}.tmp`, f);
  }

  private newCode() {
    for (;;) {
      const b = randomBytes(8);
      const s = [...b].map((x) => CODE_CHARS[x & 31]).join('');
      const code = `WW-${s.slice(0, 4)}-${s.slice(4, 8)}`;
      if (!this.recs.has(code)) return code;
    }
  }

  /** Validate (schema, limits, text) and store; the same pack again returns its existing code. */
  publish(raw: CustomPack, guestId: string, authorName: string): PublishResult {
    let pack: CustomPack;
    let issues: CustomIssue[];
    let bytes: number;
    try {
      pack = cleanPack(raw);
      issues = [...validatePack(pack), ...(Array.isArray(pack.cards) ? packTextIssues(pack) : [])];
      bytes = Buffer.byteLength(JSON.stringify(pack));
    } catch {
      // a shape the validators don't expect (a null card, steps that aren't a list, nesting too deep to walk): refused,
      // never a crash or a 500
      return { ok: false, issues: [{ field: 'pack', key: 'notAPack' }] };
    }
    if (bytes > LIMITS.packBytes) issues.push({ field: 'pack', key: 'tooBig' });
    if (issues.length) return { ok: false, issues };
    const author = { name: authorName.slice(0, 24), aid: this.authorId(guestId) };
    const hash = createHash('sha256')
      .update(canonical({ pack, aid: author.aid }))
      .digest('hex');
    const existing = this.byHash.get(hash);
    const at = this.now();
    if (existing) {
      const r = this.recs.get(existing)!;
      if (!r.hidden) {
        if (r.deleted) this.restore(r.code, 'author', guestId);
        r.lastUsedAt = at;
        this.save(r);
        return { ok: true, code: r.code, hash, author: r.pack.author! };
      }
    }
    if (this.stats().bytes + bytes > this.maxTotalBytes) return { ok: false, issues: [{ field: 'pack', key: 'storeFull' }] };
    const code = this.newCode();
    this.save({
      code,
      hash,
      pack: { ...pack, author, code, createdAt: at },
      guestHash: this.guestHash(guestId),
      createdAt: at,
      lastUsedAt: at,
      matches: [],
      reports: 0,
      log: [{ at, by: 'author', action: 'published' }],
    });
    return { ok: true, code, hash, author };
  }

  record(code: string): PackRecord | undefined {
    return this.recs.get(code);
  }

  /** The pack as players see it, or null when unknown, hidden or deleted. Counts as a use. */
  get(code: string, use = true): PublicPack | null {
    const r = this.recs.get(code);
    if (!r || r.hidden || r.deleted) return null;
    if (use && this.now() - r.lastUsedAt > DAY) {
      r.lastUsedAt = this.now();
      this.save(r);
    }
    const warnings = r.pack.cards.flatMap((c) => {
      const w = c.behavior.kind === 'blocks' ? powerWarning(c.behavior) : null;
      return w ? [{ cardId: c.id, level: w.level }] : [];
    });
    return { ...r.pack, code: r.code, author: r.pack.author!, createdAt: r.createdAt, warnings };
  }

  isAuthor(code: string, guestId: string) {
    return this.recs.get(code)?.guestHash === this.guestHash(guestId);
  }

  private change(code: string, by: string, action: PackLogEntry['action'], f: (r: PackRecord) => boolean, reason?: string) {
    const r = this.recs.get(code);
    if (!r || !f(r)) return false;
    r.log.push({ at: this.now(), by, action, ...(reason ? { reason } : {}) });
    this.save(r);
    return true;
  }

  /** Soft delete: the code stops resolving; matches and replays keep their copy. Author (own packs) or moderator. */
  delete(code: string, by: 'author' | 'moderator', guestId?: string) {
    if (by === 'author' && (!guestId || !this.isAuthor(code, guestId))) return false;
    return this.change(code, by, 'deleted', (r) => !r.deleted && !!(r.deleted = { at: this.now(), by }));
  }

  /** Undo a soft delete: the author (of their own pack, unless a moderator deleted it) or a moderator. A pack the
   * retention job expired comes back for its author or a moderator until it is purged. */
  restore(code: string, by: 'author' | 'moderator', guestId?: string) {
    if (by === 'author' && (!guestId || !this.isAuthor(code, guestId) || this.recs.get(code)?.deleted?.by === 'moderator')) return false;
    return this.change(code, by, 'restored', (r) => {
      if (!r.deleted) return false;
      delete r.deleted;
      r.lastUsedAt = this.now();
      return true;
    });
  }

  hide(code: string, reason: string) {
    return this.change(code, 'moderator', 'hidden', (r) => !r.hidden && !!(r.hidden = { at: this.now(), reason: reason.slice(0, 200) }), reason.slice(0, 200));
  }

  unhide(code: string) {
    return this.change(code, 'moderator', 'unhidden', (r) => !!r.hidden && delete r.hidden);
  }

  promote(code: string, keep = true) {
    return this.change(code, 'moderator', keep ? 'promoted' : 'unpromoted', (r) => {
      if (keep === !!r.promoted) return false;
      if (keep) r.promoted = { at: this.now() };
      else delete r.promoted;
      return true;
    });
  }

  report(code: string) {
    return this.change(code, 'system', 'reported', (r) => !!++r.reports);
  }

  /** A stored match uses the pack: it is kept (and stays resolvable) while that match is stored. */
  usedBy(code: string, matchId: string) {
    const r = this.recs.get(code);
    if (!r) return;
    r.lastUsedAt = this.now();
    if (!r.matches.includes(matchId)) r.matches.push(matchId);
    this.save(r);
  }

  /**
   * The retention job: soft-delete (log `expired`) packs unused for the retention period, unless promoted or still
   * used by a stored match; purge packs soft-deleted (by anyone) longer than the grace period, unless promoted.
   */
  sweep(matchExists: (id: string) => boolean): { expired: string[]; purged: string[] } {
    const expired: string[] = [];
    const purged: string[] = [];
    const t = this.now();
    for (const r of [...this.recs.values()]) {
      r.matches = r.matches.filter(matchExists);
      if (r.promoted) continue;
      if (r.deleted && t - r.deleted.at >= this.purgeMs) {
        this.recs.delete(r.code);
        this.byHash.delete(r.hash);
        this.sizes.delete(r.code);
        if (this.dir) rmSync(join(this.dir, `${r.code}.json`), { force: true });
        purged.push(r.code);
      } else if (!r.deleted && !r.matches.length && t - r.lastUsedAt >= this.retentionMs) {
        r.deleted = { at: t, by: 'system' };
        r.log.push({ at: t, by: 'system', action: 'expired' });
        this.save(r);
        expired.push(r.code);
      }
    }
    return { expired, purged };
  }

  /** Counts by state and total bytes (the wizwar.packs and wizwar.packs.size metrics). */
  stats() {
    const out = { active: 0, deleted: 0, hidden: 0, promoted: 0, bytes: 0 };
    for (const r of this.recs.values()) {
      if (r.deleted) out.deleted++;
      else if (r.hidden) out.hidden++;
      else out.active++;
      if (r.promoted) out.promoted++;
      out.bytes += this.sizes.get(r.code) ?? 0;
    }
    return out;
  }

  /** Everything, for the moderator view. */
  list(): PackRecord[] {
    return [...this.recs.values()].sort((a, b) => b.createdAt - a.createdAt);
  }
}

// Player problem reports (wiz-war-3e3.16, docs/architecture/problem-reports.md): validate, scrub and cap what the
// client sends, add the server's side (the match's replay, its recent server logs), and keep them on disk under
// DATA_DIR/reports with a retention limit and a total size cap. Reports are pseudonymous: no guest ids, tokens,
// addresses or player names; the reporter appears only as a hash salted per store.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Attributes } from '@opentelemetry/api';
import type { ReplayRecord } from '@wizwar/engine';
import { scrub } from './clientErrors.js';
import type { IssueState, PublishLevel } from './githubIssues.js';
import type { RecentLog } from './telemetry.js';

export const REPORT_CATEGORIES = ['gameplay', 'rules', 'graphics', 'performance', 'audio', 'connection', 'text', 'other', 'pack'] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** Largest request body (the screenshot is most of it). */
export const MAX_REPORT_BYTES = 4 * 1024 * 1024;
const MAX_SCREENSHOT_CHARS = 900 * 1024;
/** Images the player attached (wiz-war-l49): at most this many, each at most this many bytes once decoded. */
export const MAX_ATTACHMENTS = 2;
export const MAX_ATTACHMENT_BYTES = 1024 * 1024;
export type ImageType = 'image/jpeg' | 'image/webp';
const EXT: Record<ImageType, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const DAY = 86_400_000;

export interface ReportLogLine {
  t: number;
  level: string;
  event?: string;
  body: string;
}

/** What a stored report holds (the screenshot is a separate .jpg beside it). */
export interface ProblemReport {
  id: string;
  receivedAt: number;
  category: ReportCategory;
  description: string;
  /** only when the player chose to give it */
  contact?: string;
  reporter?: string;
  client: Record<string, string | number | boolean>;
  settings: Record<string, string | number | boolean>;
  logs: ReportLogLine[];
  errors: ReportLogLine[];
  frames: { t: number; ms: number }[];
  /** recent client trace/span ids (WebSocket messages and requests), newest last */
  traces: { t: number; kind: string; traceId: string; spanId: string }[];
  traceId?: string;
  matchId?: string;
  tutorial?: { id: string; step: string };
  /** the match's replay up to the moment of the report (step = actions.length) */
  replay?: ReplayRecord;
  step?: number;
  /** server log records about this match from around the report */
  serverLogs: (Omit<RecentLog, 'attributes'> & { attributes: Attributes })[];
  hasScreenshot: boolean;
  /** images the player attached, stored as <id>.a<n>.<ext> */
  attachments?: { type: ImageType; bytes: number }[];
  /** what the player allowed on the public GitHub issue (wiz-war-a6k); summary when absent */
  publish?: PublishLevel;
  /** the GitHub issue filed for it */
  issue?: IssueState;
}

export type ReportSummary = Pick<ProblemReport, 'id' | 'receivedAt' | 'category' | 'matchId' | 'hasScreenshot' | 'step'> & {
  description: string;
  version?: string;
  screen?: string;
  attachments?: number;
};

const clean = (v: unknown, max: number) => (typeof v === 'string' ? scrub(v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')).slice(0, max) : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** A flat record of short scalar values (client info, settings): at most `max` keys, strings scrubbed. */
function flat(v: unknown, max = 80): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v).slice(0, max)) {
    if (!/^[\w.-]{1,64}$/.test(k) || /token|secret|password|name|email/i.test(k)) continue;
    if (typeof x === 'boolean' || num(x) !== undefined) out[k] = x as number | boolean;
    else if (typeof x === 'string') out[k] = clean(x, 200)!;
  }
  return out;
}

function lines(v: unknown, max: number, bodyMax: number): ReportLogLine[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(-max)
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({ t: num(x.t) ?? 0, level: clean(x.level, 8) ?? 'INFO', ...(clean(x.event, 80) ? { event: clean(x.event, 80) } : {}), body: clean(x.body, bodyMax) ?? '' }));
}

/** What the bytes are, by their magic numbers (not by what the client says), or null when not an allowed image. */
export function imageType(b: Buffer): ImageType | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** A JPEG without its metadata segments (APP1-APP15: EXIF, GPS, XMP, ...; and comments); APP0 (JFIF) is kept. */
export function stripJpegMetadata(b: Buffer): Buffer {
  if (imageType(b) !== 'image/jpeg') return b;
  const parts: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xda) break; // start of scan: the rest is image data
    const len = b.readUInt16BE(i + 2);
    if (!((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)) parts.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  parts.push(b.subarray(i));
  return Buffer.concat(parts);
}

/** Larger sides are refused: a few hundred bytes can declare gigapixels and stall the viewer that decodes them (WS6). */
export const MAX_IMAGE_SIDE = 8192;

/** The width and height the image declares (JPEG SOF, WebP VP8/VP8L/VP8X), or null when they can't be read. */
export function imageSize(b: Buffer): { w: number; h: number } | null {
  const t = imageType(b);
  if (t === 'image/jpeg') {
    let i = 2;
    while (i + 9 <= b.length && b[i] === 0xff) {
      const marker = b[i + 1];
      if (marker === 0xda) return null;
      // SOF0-SOF15, except DHT (c4), JPG (c8) and DAC (cc)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  if (t === 'image/webp' && b.length >= 30) {
    const chunk = b.toString('latin1', 12, 16);
    if (chunk === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (chunk === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const v = b.readUInt32LE(21);
      return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) };
    }
  }
  return null;
}

/** A data: URL holding an allowed image within `max` bytes, decoded, checked by magic bytes and stripped; else null. */
export function decodeImage(v: unknown, max: number): { type: ImageType; data: Buffer } | null {
  if (typeof v !== 'string' || v.length > Math.ceil(max / 3) * 4 + 40) return null;
  const m = /^data:image\/(?:jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(v);
  if (!m) return null;
  const data = Buffer.from(m[1], 'base64');
  const type = imageType(data);
  if (!type || data.length > max) return null;
  // an image with no readable size has no frame header either, so nothing would decode it
  const size = imageSize(data);
  if (size && (size.w > MAX_IMAGE_SIDE || size.h > MAX_IMAGE_SIDE)) return null;
  return { type, data: type === 'image/jpeg' ? stripJpegMetadata(data) : data };
}

/** The client's part of a report, validated, scrubbed and capped; null when it isn't one. */
export function sanitizeReport(
  body: unknown,
):
  | (Omit<ProblemReport, 'id' | 'receivedAt' | 'replay' | 'step' | 'serverLogs' | 'reporter' | 'hasScreenshot' | 'attachments'> & { screenshot?: Buffer; images?: { type: ImageType; data: Buffer }[] })
  | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const category = REPORT_CATEGORIES.find((c) => c === b.category);
  const description = clean(b.description, 2000)?.trim();
  if (!category || !description) return null;
  // the player typed it in to be contacted: kept as given (not scrubbed), only trimmed and capped
  const contact =
    typeof b.contact === 'string'
      ? b.contact
          .replace(/[\u0000-\u001f\u007f]/g, '')
          .trim()
          .slice(0, 200)
      : '';
  const shotImg = typeof b.screenshot === 'string' && b.screenshot.length <= MAX_SCREENSHOT_CHARS ? decodeImage(b.screenshot, MAX_SCREENSHOT_CHARS) : null;
  const shot = shotImg?.type === 'image/jpeg' ? shotImg.data : undefined;
  // attachments are what the player chose to send: anything that isn't an allowed image rejects the report
  if (b.attachments !== undefined && (!Array.isArray(b.attachments) || b.attachments.length > MAX_ATTACHMENTS)) return null;
  const images = ((b.attachments as unknown[] | undefined) ?? []).map((a) => decodeImage(a, MAX_ATTACHMENT_BYTES));
  if (images.some((a) => !a)) return null;
  const matchId = typeof b.matchId === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(b.matchId) ? b.matchId : undefined;
  const traceId = typeof b.traceId === 'string' && /^[0-9a-f]{32}$/.test(b.traceId) ? b.traceId : undefined;
  const tut = b.tutorial as Record<string, unknown> | undefined;
  const tutorial = tut && typeof tut === 'object' && clean(tut.id, 32) ? { id: clean(tut.id, 32)!, step: clean(tut.step, 64) ?? '' } : undefined;
  const frames = Array.isArray(b.frames)
    ? b.frames
        .slice(-100)
        .map((f) => ({ t: num(f?.t) ?? 0, ms: num(f?.ms) ?? 0 }))
        .filter((f) => f.ms > 0)
    : [];
  const traces = Array.isArray(b.traces)
    ? b.traces
        .slice(-50)
        .filter((x) => x && /^[0-9a-f]{32}$/.test(x.traceId) && /^[0-9a-f]{16}$/.test(x.spanId))
        .map((x) => ({ t: num(x.t) ?? 0, kind: clean(x.kind, 40) ?? '', traceId: x.traceId as string, spanId: x.spanId as string }))
    : [];
  return {
    category,
    description,
    traces,
    publish: b.publish === 'full' ? 'full' : 'summary',
    ...(contact ? { contact } : {}),
    client: flat(b.client),
    settings: flat(b.settings, 120),
    logs: lines(b.logs, 100, 500),
    errors: lines(b.errors, 20, 4000),
    frames,
    ...(traceId ? { traceId } : {}),
    ...(matchId ? { matchId } : {}),
    ...(tutorial ? { tutorial } : {}),
    ...(shot ? { screenshot: shot } : {}),
    ...(images.length ? { images: images as { type: ImageType; data: Buffer }[] } : {}),
  };
}

/** Seat names are what players typed: a report's replay calls them Wizard 1, 2, ... instead. */
export function anonymiseReplay(r: ReplayRecord): ReplayRecord {
  const label = (i: number) => `Wizard ${i + 1}`;
  return {
    ...r,
    name: 'reported match',
    seats: r.seats.map((s, i) => ({ ...s, name: label(i) })),
    config: { ...r.config, players: r.config.players.map((p, i) => ({ ...p, name: label(i) })) },
  };
}

const DROP_ATTR = /address|name|token|user_agent|email/i;
/** What ties a server log record to a report: its match, the reporter's guest hash, or one of its trace ids. */
export interface LogKeys {
  matchId?: string;
  guestHash?: string;
  traceIds?: string[];
}

/** Server log records about the reporter (match, guest, traces) from the half hour before a report, without
 * addresses, names or guest ids. */
export function serverLogsFor(all: readonly RecentLog[], keys: LogKeys, now: number, max = 300) {
  const traces = new Set(keys.traceIds ?? []);
  const hit = (r: RecentLog) =>
    (!!keys.matchId && r.attributes['wizwar.match.id'] === keys.matchId) || (!!keys.guestHash && r.attributes['wizwar.guest.hash'] === keys.guestHash) || (!!r.traceId && traces.has(r.traceId));
  return all
    .filter((r) => r.time >= now - 30 * 60_000 && r.time <= now + 60_000 && hit(r))
    .slice(-max)
    .map((r) => ({
      ...r,
      body: scrub(r.body),
      attributes: Object.fromEntries(Object.entries(r.attributes).filter(([k]) => !DROP_ATTR.test(k) && k !== 'wizwar.guest.id')) as Attributes,
    }));
}

export interface ReportStoreOptions {
  retentionDays?: number;
  maxReports?: number;
  maxBytes?: number;
  now?: () => number;
}

/** Reports on disk: <dir>/<id>.json, <id>.jpg (screenshot) and <id>.a<n>.<jpg|webp> (attachments). */
export class ReportStore {
  readonly dir: string;
  private salt: Buffer;
  private retentionDays: number;
  private maxReports: number;
  private maxBytes: number;
  private now: () => number;
  constructor(dataDir: string, o: ReportStoreOptions = {}) {
    this.dir = join(dataDir, 'reports');
    mkdirSync(this.dir, { recursive: true });
    this.retentionDays = o.retentionDays ?? 90;
    this.maxReports = o.maxReports ?? 500;
    this.maxBytes = o.maxBytes ?? 200 * 1024 * 1024;
    this.now = o.now ?? Date.now;
    const saltFile = join(this.dir, '.salt');
    if (!existsSync(saltFile)) writeFileSync(saltFile, randomBytes(16).toString('hex'), { mode: 0o600 });
    this.salt = Buffer.from(readFileSync(saltFile, 'utf8').trim(), 'hex');
  }

  /** A stable pseudonym for a guest within this store (several reports from one player group together). */
  reporter(guestId: string) {
    return createHash('sha256').update(this.salt).update(guestId).digest('hex').slice(0, 16);
  }

  save(r: Omit<ProblemReport, 'id' | 'receivedAt' | 'hasScreenshot' | 'attachments'> & { screenshot?: Buffer; images?: { type: ImageType; data: Buffer }[] }): ProblemReport {
    const receivedAt = this.now();
    const id = `r-${receivedAt.toString(36)}-${randomBytes(4).toString('hex')}`;
    const { screenshot, images = [], ...rest } = r;
    const rec: ProblemReport = {
      id,
      receivedAt,
      ...rest,
      hasScreenshot: !!screenshot,
      ...(images.length ? { attachments: images.map((a) => ({ type: a.type, bytes: a.data.length })) } : {}),
    };
    if (screenshot) writeFileSync(join(this.dir, `${id}.jpg`), screenshot);
    images.forEach((a, n) => writeFileSync(join(this.dir, `${id}.a${n}.${EXT[a.type]}`), a.data));
    writeFileSync(join(this.dir, `${id}.json`), JSON.stringify(rec));
    this.purge();
    return rec;
  }

  private ids() {
    return readdirSync(this.dir)
      .filter((f) => /^r-[a-z0-9]+-[0-9a-f]{8}\.json$/.test(f))
      .map((f) => f.slice(0, -5))
      .sort((a, b) => parseInt(a.split('-')[1], 36) - parseInt(b.split('-')[1], 36));
  }

  private valid = (id: string) => /^r-[a-z0-9]+-[0-9a-f]{8}$/.test(id);

  get(id: string): ProblemReport | null {
    if (!this.valid(id)) return null;
    try {
      return JSON.parse(readFileSync(join(this.dir, `${id}.json`), 'utf8'));
    } catch {
      return null;
    }
  }

  screenshot(id: string): Buffer | null {
    if (!this.valid(id)) return null;
    const f = join(this.dir, `${id}.jpg`);
    return existsSync(f) ? readFileSync(f) : null;
  }

  attachment(id: string, n: number): { type: ImageType; data: Buffer } | null {
    const a = this.get(id)?.attachments?.[n];
    if (!a || !EXT[a.type]) return null;
    const f = join(this.dir, `${id}.a${n}.${EXT[a.type]}`);
    return existsSync(f) ? { type: a.type, data: readFileSync(f) } : null;
  }

  /** The unguessable key in a report's public image and replay URLs (only served when the player published it). */
  publicKey(id: string) {
    return createHmac('sha256', this.salt).update(`public:${id}`).digest('hex').slice(0, 32);
  }

  /** The report a public key belongs to (public URLs carry no id: ids hold the exact time of the report). */
  byPublicKey(key: string): string | null {
    return this.ids().find((id) => this.publicKey(id) === key) ?? null;
  }

  setIssue(id: string, issue: IssueState) {
    const r = this.get(id);
    if (r) writeFileSync(join(this.dir, `${id}.json`), JSON.stringify({ ...r, issue }));
  }

  /** Reports whose GitHub issue still waits to be filed, oldest first. */
  pendingIssues(): string[] {
    return this.ids().filter((id) => this.get(id)?.issue?.state === 'pending');
  }

  /** Every file of a report. */
  private files(id: string) {
    return readdirSync(this.dir)
      .filter((f) => f.startsWith(`${id}.`))
      .map((f) => join(this.dir, f));
  }

  /** Newest first. */
  list(): ReportSummary[] {
    return this.ids()
      .reverse()
      .map((id) => this.get(id))
      .filter((r): r is ProblemReport => !!r)
      .map((r) => ({
        id: r.id,
        receivedAt: r.receivedAt,
        category: r.category,
        description: r.description.slice(0, 160),
        ...(r.matchId ? { matchId: r.matchId } : {}),
        ...(r.step !== undefined ? { step: r.step } : {}),
        hasScreenshot: r.hasScreenshot,
        ...(r.attachments?.length ? { attachments: r.attachments.length } : {}),
        ref: this.publicKey(r.id).slice(0, 12),
        ...(r.issue ? { issue: { state: r.issue.state, ...(r.issue.url ? { url: r.issue.url } : {}) } } : {}),
        ...(typeof r.client.version === 'string' ? { version: r.client.version } : {}),
        ...(typeof r.client.screen === 'string' ? { screen: r.client.screen } : {}),
      }));
  }

  private remove(id: string) {
    for (const f of this.files(id)) rmSync(f, { force: true });
  }

  private size(id: string) {
    return this.files(id).reduce((n, f) => n + statSync(f).size, 0);
  }

  /** Delete reports past the retention, then the oldest until within the count and size caps; returns how many went. */
  purge(): number {
    const cutoff = this.now() - this.retentionDays * DAY;
    let ids = this.ids();
    let removed = 0;
    for (const id of ids)
      if (parseInt(id.split('-')[1], 36) < cutoff) {
        this.remove(id);
        removed++;
      }
    ids = this.ids();
    const sizes = new Map(ids.map((id) => [id, this.size(id)]));
    let total = [...sizes.values()].reduce((a, b) => a + b, 0);
    while (ids.length && (ids.length > this.maxReports || total > this.maxBytes)) {
      const id = ids.shift()!;
      total -= sizes.get(id) ?? 0;
      this.remove(id);
      removed++;
    }
    return removed;
  }
}

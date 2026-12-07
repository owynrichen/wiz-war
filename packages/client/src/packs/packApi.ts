// The card pack API from the browser (specs/012-card-creator phase 3, contracts/api.md): signed in with this
// device's guest token.
import type { CustomCardsConfig, CustomIssue, CustomPack } from '@wizwar/engine';

export interface PublicPack extends CustomPack {
  code: string;
  author: { name: string; aid: string };
  createdAt: number;
  warnings: { cardId: string; level: 'strong' | 'weak' }[];
}

export type PublishReply = { ok: true; code: string; author: { name: string } } | { ok: false; status: number; issues?: CustomIssue[]; key?: string };

const auth = (): Record<string, string> => {
  const token = localStorage.getItem('wizwar.token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export const CODE_RE = /^WW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** A code as typed (any case, spaces, missing dashes) in its canonical form, or null. */
export function normalizeCode(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[^0-9A-Z]/g, '');
  const body = s.startsWith('WW') ? s.slice(2) : s;
  const code = body.length === 8 ? `WW-${body.slice(0, 4)}-${body.slice(4)}` : '';
  return CODE_RE.test(code) ? code : null;
}

export const packLink = (code: string) => `${location.origin}/?cards=${code}`;

export async function publishPack(pack: CustomPack): Promise<PublishReply> {
  const r = await fetch('/api/packs', { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(pack) });
  const body = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, code: body.code, author: body.author } : { ok: false, status: r.status, issues: body.issues, key: body.key };
}

export async function getPack(code: string): Promise<PublicPack | null> {
  const r = await fetch(`/api/packs/${encodeURIComponent(code)}`);
  return r.ok ? ((await r.json()) as PublicPack) : null;
}

export async function matchCards(matchId: string): Promise<CustomCardsConfig | null> {
  const r = await fetch(`/api/matches/${encodeURIComponent(matchId)}/cards`);
  return r.ok ? ((await r.json()) as CustomCardsConfig) : null;
}

export async function deletePack(code: string, restore = false): Promise<boolean> {
  const r = await fetch(`/api/packs/${encodeURIComponent(code)}${restore ? '/restore' : ''}`, { method: restore ? 'POST' : 'DELETE', headers: auth() });
  return r.ok;
}

export async function reportPack(code: string, reason: string, comment: string): Promise<boolean> {
  const r = await fetch(`/api/packs/${encodeURIComponent(code)}/report`, { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ reason, comment }) });
  return r.ok;
}

/** Packs this device published (code, name), newest first: for Delete and Restore. */
const MINE = 'wizwar.workshop.published';
export function myPacks(): { code: string; name: string; at: number; deleted?: boolean }[] {
  try {
    return JSON.parse(localStorage.getItem(MINE) ?? '[]');
  } catch {
    return [];
  }
}
export function rememberPack(p: { code: string; name: string; deleted?: boolean }) {
  const list = myPacks().filter((x) => x.code !== p.code);
  localStorage.setItem(MINE, JSON.stringify([{ ...p, at: Date.now() }, ...list].slice(0, 100)));
}

// Text checks for player-made cards and packs (specs/012-card-creator decision 6): no links, handles or addresses, and
// no words from a small block list. The server is authoritative; the editor shows the same result early.
import type { CustomIssue, CustomPack } from './schema.js';

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|gg|ly|me|xyz|ru|tk|app|dev|co|info|biz)\b|@[a-z0-9_]{2,}|\b[\w.+-]+@[\w-]+\.[\w.]+)/i;
// deliberately short: common slurs and obscenities (word starts, any case); extend in one place
const BLOCKED = ['fuck', 'shit', 'cunt', 'nigg', 'fag', 'retard', 'whore', 'slut', 'nazi', 'kike', 'chink', 'tranny'];
const BLOCKED_RE = new RegExp(`(^|[^\\p{L}])(${BLOCKED.join('|')})`, 'iu');

/** 'link', 'blocked' or null. */
export function textIssue(s: string): 'link' | 'blocked' | null {
  // look through simple disguises: digits and symbols for letters
  // and through width, zero-width and direction characters (wiz-war-nhll.2: "sh\u200bit", fullwidth "www．x．com")
  const folded = s.normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '');
  const plain = folded.replace(/[0]/g, 'o').replace(/[1!|]/g, 'i').replace(/[3]/g, 'e').replace(/[4@]/g, 'a').replace(/[5$]/g, 's');
  if (LINK.test(s) || LINK.test(folded)) return 'link';
  if (BLOCKED_RE.test(plain)) return 'blocked';
  return null;
}

/** Text problems in a pack's name, description and every card's name and text. */
export function packTextIssues(p: CustomPack): CustomIssue[] {
  const out: CustomIssue[] = [];
  if (!p || typeof p !== 'object') return out;
  const check = (field: string, v: unknown) => {
    const k = typeof v === 'string' ? textIssue(v) : null;
    if (k) out.push({ field, key: k === 'link' ? 'noLinks' : 'blockedWords' });
  };
  check('name', p.name);
  check('description', p.description);
  (Array.isArray(p.cards) ? p.cards : []).forEach((c, i) => {
    check(`cards.${i}.name`, c?.name);
    check(`cards.${i}.text`, c?.text);
  });
  return out;
}

// Card pack moderation (specs/012-card-creator phase 5), inside the admin report viewer (/?reports, REPORTS_TOKEN):
// every pack with its state, reports and last use; one pack's cards, author, matches and audit log; hide, unhide,
// delete, restore, promote and unpromote. Pack reports are the viewer's "Card pack" reports.
import { installCustomCards, type CustomPack } from '@wizwar/engine';
import { useEffect, useState } from 'react';
import { CardFace } from '../CardFace';
import { formatDate, t } from '../i18n';
import { showCard } from '../workshop/customCards';
import '../packs/packs.css';

interface Row {
  code: string;
  name: string;
  cards: number;
  author?: { name: string; aid: string };
  createdAt: number;
  lastUsedAt: number;
  reports: number;
  matches: string[];
  hidden?: { at: number; reason: string };
  deleted?: { at: number; by: string };
  promoted?: { at: number };
}
interface Full extends Omit<Row, 'name' | 'cards'> {
  pack: CustomPack & { author?: { name: string } };
  log: { at: number; by: string; action: string; reason?: string }[];
}

const state = (r: Pick<Row, 'hidden' | 'deleted' | 'promoted'>) => (r.deleted ? 'deleted' : r.hidden ? 'hidden' : 'active');
type Sort = 'reports' | 'recent' | 'lastUsed';

export default function PackModeration({ token }: { token: string }) {
  const [list, setList] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<Full | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('reports');
  const [reason, setReason] = useState('');
  const call = (path: string, init?: RequestInit) => fetch(path, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) } });
  const load = async () => {
    const r = await call('/api/admin/packs');
    if (!r.ok) return setError(t('reports.packs.unavailable'));
    setList((await r.json()) as Row[]);
  };
  const show = async (code: string) => {
    const r = await call(`/api/admin/packs/${code}`);
    if (!r.ok) return setError(t('reports.packs.unavailable'));
    const full = (await r.json()) as Full;
    // preview only: the moderator's copy under its stored ids
    try {
      installCustomCards(full.pack.cards);
    } catch {
      // an invalid card still shows its data below
    }
    full.pack.cards.forEach(showCard);
    setOpen(full);
  };
  useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (op: string) => {
    if (!open) return;
    const r = await call(`/api/admin/packs/${open.code}/${op}`, { method: 'POST', body: JSON.stringify({ reason }) });
    if (!r.ok) setError(t('reports.packs.failed', { op: t(`reports.packs.op.${op}`) }));
    await Promise.all([load(), show(open.code)]);
  };
  const rows = [...(list ?? [])].sort((a, b) =>
    sort === 'reports' ? b.reports - a.reports || b.createdAt - a.createdAt : sort === 'recent' ? b.createdAt - a.createdAt : a.lastUsedAt - b.lastUsedAt,
  );
  const ops = open
    ? (['hide', 'unhide', 'delete', 'restore', 'promote', 'unpromote'] as const).filter((op) =>
        op === 'hide' ? !open.hidden : op === 'unhide' ? !!open.hidden : op === 'delete' ? !open.deleted : op === 'restore' ? !!open.deleted : op === 'promote' ? !open.promoted : !!open.promoted,
      )
    : [];
  return (
    <div className="pack-moderation">
      <section aria-labelledby="packs-list">
        <h2 id="packs-list">{t('reports.packs.title')}</h2>
        {error && <p role="alert">{error}</p>}
        <label>
          {t('reports.packs.sort')}{' '}
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {(['reports', 'recent', 'lastUsed'] as const).map((s) => (
              <option key={s} value={s}>
                {t(`reports.packs.sort.${s}`)}
              </option>
            ))}
          </select>
        </label>
        {list && !list.length && <p>{t('reports.packs.none')}</p>}
        <ul>
          {rows.map((r) => (
            <li key={r.code}>
              <button className={`report-item ${open?.code === r.code ? 'on' : ''}`} aria-pressed={open?.code === r.code} onClick={() => void show(r.code)}>
                <strong data-i18n-skip>{r.name}</strong> <code dir="ltr">{r.code}</code>
                <br />
                <span className="small">
                  {t(`reports.packs.state.${state(r)}`)}
                  {r.promoted && ` · ${t('reports.packs.promoted')}`} · {t('reports.packs.reports', { n: r.reports })} · {t('reports.packs.lastUsed', { when: formatDate(new Date(r.lastUsedAt)) })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {open && (
        <article aria-labelledby="pack-open" className="pack-detail">
          <h2 id="pack-open" data-i18n-skip>
            {open.pack.name} <code dir="ltr">{open.code}</code>
          </h2>
          <p>
            {t(`reports.packs.state.${state(open)}`)}
            {open.promoted && ` · ${t('reports.packs.promoted')}`} ·{' '}
            {t('reports.packs.by', { name: open.pack.author?.name ?? '?', aid: open.pack.author && 'aid' in open.pack.author ? String((open.pack.author as { aid: string }).aid) : '?' })} ·{' '}
            {t('reports.packs.reports', { n: open.reports })} · {t('reports.packs.matches', { n: open.matches.length })}
          </p>
          {open.pack.description && (
            <p dir="auto" data-i18n-skip>
              {open.pack.description}
            </p>
          )}
          <ul className="pack-cards">
            {open.pack.cards.map((c) => (
              <li key={c.id}>
                <CardFace defId={c.id} width={140} lazy />
              </li>
            ))}
          </ul>
          <label>
            {t('reports.packs.reason')} <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="pack-ops">
            {ops.map((op) => (
              <button key={op} onClick={() => void act(op)}>
                {t(`reports.packs.op.${op}`)}
              </button>
            ))}
          </div>
          <h3>{t('reports.packs.log')}</h3>
          <table>
            <tbody>
              {open.log.map((l, i) => (
                <tr key={i}>
                  <td>{formatDate(new Date(l.at))}</td>
                  <td>{t(`reports.packs.by.${l.by}`)}</td>
                  <td>{t(`reports.packs.action.${l.action}`)}</td>
                  <td data-i18n-skip>{l.reason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      )}
    </div>
  );
}

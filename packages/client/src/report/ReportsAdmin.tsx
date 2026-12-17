// The admin problem-report viewer (wiz-war-3e3.16): /?reports, behind REPORTS_TOKEN. Lists reports, shows one with
// its client info, display, logs, errors, frames, trace ids (linked to the server's log lines in the report and to
// Grafana Explore when GRAFANA_URL is set), the screenshot, and a Reproduce action that opens the match's replay at
// the moment of the report. Export to a bead runs from `npm run reports -- bead <id>` (shown as a command to copy).
import type { ReplayRecord } from '@wizwar/engine';
import { Loading } from '../ui';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { formatDate, t } from '../i18n';
import './report.css';
// registers the report text
import './capture';

// card pack moderation (specs/012-card-creator phase 5)
const PackModeration = lazy(() => import('./PackModeration'));

interface Summary {
  id: string;
  receivedAt: number;
  category: string;
  description: string;
  matchId?: string;
  step?: number;
  screen?: string;
  version?: string;
  hasScreenshot: boolean;
  attachments?: { type: string; bytes: number }[];
  issue?: { state: 'pending' | 'filed' | 'duplicate' | 'failed'; url?: string; error?: string };
}
interface LogLine {
  t?: number;
  time?: number;
  level?: string;
  severity?: string;
  event?: string;
  body: string;
  traceId?: string;
  attributes?: Record<string, unknown>;
}
interface Report extends Summary {
  contact?: string;
  reporter?: string;
  client: Record<string, unknown>;
  settings: Record<string, unknown>;
  logs: LogLine[];
  errors: LogLine[];
  frames: { t: number; ms: number }[];
  traces: { t: number; kind: string; traceId: string; spanId: string }[];
  traceId?: string;
  tutorial?: { id: string; step: string };
  replay?: ReplayRecord;
  serverLogs: LogLine[];
}
export interface Links {
  grafana: string | null;
  tempoUid: string;
  logsUid: string | null;
}

/** Grafana Explore URLs for a trace id: the trace in Tempo, and its log lines when a logs data source is set. */
export function exploreLinks(l: Links, traceId: string): { trace?: string; logs?: string } {
  if (!l.grafana) return {};
  const base = l.grafana.replace(/\/$/, '');
  const pane = (uid: string, query: Record<string, unknown>) =>
    `${base}/explore?schemaVersion=1&orgId=1&panes=${encodeURIComponent(JSON.stringify({ a: { datasource: uid, queries: [{ refId: 'A', datasource: { uid }, ...query }], range: { from: 'now-30d', to: 'now' } } }))}`;
  return {
    trace: pane(l.tempoUid, { queryType: 'traceql', query: traceId }),
    ...(l.logsUid ? { logs: pane(l.logsUid, { expr: `{service_name=~"wizwar.*"} | trace_id="${traceId}"` }) } : {}),
  };
}

const when = (n?: number) => (n ? formatDate(new Date(n), { timeStyle: 'medium' }) : '');

export default function ReportsAdmin({ onReproduce, onClose }: { onReproduce: (record: ReplayRecord, step: number) => void; onClose: () => void }) {
  // the reports token is never kept here: signing in trades it for an HttpOnly session cookie (wiz-war-atjk)
  const [token, setToken] = useState(true);
  const [draft, setDraft] = useState('');
  const [list, setList] = useState<Summary[] | null>(null);
  const [links, setLinks] = useState<Links>({ grafana: null, tempoUid: 'tempo', logsUid: null });
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Report | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [pics, setPics] = useState<string[]>([]);
  const [traceFilter, setTraceFilter] = useState<string | null>(null);
  const [tab, setTab] = useState<'reports' | 'packs'>(() => (new URLSearchParams(location.search).get('reports') === 'packs' ? 'packs' : 'reports'));
  const signedIn = useRef(false);
  const get = (path: string) => fetch(path, { credentials: 'same-origin' });

  useEffect(() => {
    if (!token) return;
    get('/api/reports')
      .then(async (r) => {
        if (!r.ok) throw new Error(t('reports.denied'));
        const body = await r.json();
        signedIn.current = true;
        setList(body.reports);
        // ?reports=<ref or id> (the link on a GitHub issue) opens that report
        const want = new URLSearchParams(location.search).get('reports');
        const hit = want && (body.reports as { id: string; ref?: string }[]).find((x) => x.id === want || x.ref === want);
        if (hit) void show(hit.id);
        setLinks(body.links);
        setError(null);
      })
      .catch((e) => {
        // no session yet is the normal first visit: just ask for the token
        setError(signedIn.current ? e.message : null);
        setToken(false);
      });
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = async (id: string) => {
    setTraceFilter(null);
    const r = await get(`/api/reports/${id}`);
    if (!r.ok) return setError(t('reports.loadFailed'));
    const rep: Report = await r.json();
    setOpen(rep);
    if (shot) URL.revokeObjectURL(shot);
    setShot(rep.hasScreenshot ? URL.createObjectURL(await (await get(`/api/reports/${id}/screenshot`)).blob()) : null);
    pics.forEach((p) => URL.revokeObjectURL(p));
    setPics(await Promise.all((rep.attachments ?? []).map(async (_, n) => URL.createObjectURL(await (await get(`/api/reports/${id}/attachment/${n}`)).blob()))));
  };

  if (!token)
    return (
      <main className="reports-admin">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetch('/api/reports/session', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: draft }) }).then((r) => {
              setDraft('');
              if (r.ok) {
                signedIn.current = false;
                setError(null);
                setToken(true);
              } else setError(t('reports.denied'));
            });
          }}
        >
          <h1>{t('reports.title')}</h1>
          {error && <p role="alert">{error}</p>}
          <label>
            {t('reports.token')} <input type="password" className="reports-token" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>{' '}
          <button type="submit">{t('reports.signIn')}</button>{' '}
          <button type="button" onClick={onClose}>
            {t('common.back')}
          </button>
        </form>
      </main>
    );

  const kv = (o: Record<string, unknown>) => (
    <table>
      <tbody>
        {Object.entries(o).map(([k, v]) => (
          <tr key={k}>
            <th scope="row" data-i18n-skip>
              {k}
            </th>
            <td data-i18n-skip>{String(v)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const logTable = (rows: LogLine[]) => (
    <pre dir="ltr" data-i18n-skip tabIndex={0}>
      {rows
        .map(
          (l) =>
            `${when(l.t ?? l.time)} ${l.level ?? l.severity ?? ''} ${l.event ? `[${l.event}] ` : ''}${l.body}${l.traceId ? ` trace=${l.traceId}` : ''}${l.attributes ? ` ${JSON.stringify(l.attributes)}` : ''}`,
        )
        .join('\n')}
    </pre>
  );
  const serverLogs = open ? (traceFilter ? open.serverLogs.filter((l) => l.traceId === traceFilter) : open.serverLogs) : [];

  const tabs = (
    <div role="group" aria-label={t('reports.title')} className="reports-tabs">
      {(['reports', 'packs'] as const).map((x) => (
        <button key={x} aria-pressed={tab === x} onClick={() => setTab(x)}>
          {t(`reports.tab.${x}`)}
        </button>
      ))}
    </div>
  );
  if (tab === 'packs')
    return (
      <main className="reports-admin">
        <nav aria-label={t('reports.list')}>
          <h1>{t('reports.title')}</h1>
          {tabs}
          <button onClick={onClose}>{t('common.back')}</button>
        </nav>
        <Suspense fallback={<Loading />}>
          <PackModeration />
        </Suspense>
      </main>
    );

  return (
    <main className="reports-admin">
      <nav aria-label={t('reports.list')}>
        <h1>{t('reports.title')}</h1>
        {tabs}
        <button onClick={onClose}>{t('common.back')}</button>{' '}
        <button
          onClick={() => {
            void fetch('/api/reports/session', { method: 'DELETE', credentials: 'same-origin' });
            signedIn.current = false;
            setList(null);
            setToken(false);
          }}
        >
          {t('reports.signOut')}
        </button>
        {error && <p role="alert">{error}</p>}
        {list && !list.length && <p>{t('reports.none')}</p>}
        <ul>
          {list?.map((r) => (
            <li key={r.id}>
              <button className={`report-item ${open?.id === r.id ? 'on' : ''}`} aria-pressed={open?.id === r.id} onClick={() => void show(r.id)}>
                <strong>{t(`report.cat.${r.category}`)}</strong> · {formatDate(new Date(r.receivedAt))}
                <br />
                <span className="small" data-i18n-skip>
                  {r.description}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {open && (
        <article className="report-detail" aria-label={open.id}>
          <h2 data-i18n-skip>{open.id}</h2>
          <p>
            {t(`report.cat.${open.category}`)} · {formatDate(new Date(open.receivedAt))}
          </p>
          <p data-i18n-skip className="report-description">
            {open.description}
          </p>
          {open.contact && (
            <p>
              {t('reports.contact')} <span data-i18n-skip>{open.contact}</span>
            </p>
          )}
          <p>
            {open.replay && (
              <button className="primary report-reproduce" onClick={() => onReproduce(open.replay!, open.step ?? open.replay!.actions.length)}>
                {t('reports.reproduce', { step: open.step ?? 0 })}
              </button>
            )}{' '}
            {open.tutorial && t('reports.tutorial', { id: open.tutorial.id, step: open.tutorial.step })}
          </p>
          <p className="small">
            {t('reports.bead')}{' '}
            <code dir="ltr" data-i18n-skip>
              {`npm run reports -- bead ${open.id}`}
            </code>
          </p>
          {open.issue && (
            <p className="small report-issue">
              {t('reports.issue')}{' '}
              {open.issue.url ? (
                <a href={open.issue.url} target="_blank" rel="noreferrer" dir="ltr">
                  {open.issue.url}
                </a>
              ) : (
                t(open.issue.state === 'failed' ? 'reports.issueState.failed' : 'reports.issueState.pending', { error: open.issue.error ?? '' })
              )}
            </p>
          )}
          {shot && <img className="report-screenshot" src={shot} alt={t('report.screenshotAlt')} />}
          {pics.length > 0 && (
            <section className="report-attachments" aria-label={t('reports.attachments')}>
              {pics.map((p, i) => (
                <img key={p} src={p} alt={t('report.attachmentAlt', { n: i + 1 })} />
              ))}
            </section>
          )}
          <details open>
            <summary>{t('reports.client')}</summary>
            {kv(open.client)}
          </details>
          <details>
            <summary>{t('reports.settings')}</summary>
            {kv(open.settings)}
          </details>
          <details open>
            <summary>{t('reports.traces')}</summary>
            <table>
              <tbody>
                {open.traces.map((x) => {
                  const g = exploreLinks(links, x.traceId);
                  return (
                    <tr key={x.spanId}>
                      <td>{when(x.t)}</td>
                      <td data-i18n-skip>{x.kind}</td>
                      <td>
                        <button className="small link trace-id" data-i18n-skip onClick={() => setTraceFilter(x.traceId)}>
                          {x.traceId}
                        </button>
                      </td>
                      <td>
                        {g.trace && (
                          <a href={g.trace} target="_blank" rel="noreferrer">
                            {t('reports.inTempo')}
                          </a>
                        )}{' '}
                        {g.logs && (
                          <a href={g.logs} target="_blank" rel="noreferrer">
                            {t('reports.inLogs')}
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
          <details open>
            <summary>
              {traceFilter ? t('reports.serverLogsFor', { trace: traceFilter }) : t('reports.serverLogs', { n: open.serverLogs.length })}
              {traceFilter && (
                <button className="small" onClick={() => setTraceFilter(null)}>
                  {t('reports.allLogs')}
                </button>
              )}
            </summary>
            {logTable(serverLogs)}
          </details>
          <details open>
            <summary>{t('reports.errors', { n: open.errors.length })}</summary>
            {logTable(open.errors)}
          </details>
          <details>
            <summary>{t('reports.logs', { n: open.logs.length })}</summary>
            {logTable(open.logs)}
          </details>
          <details>
            <summary>{t('reports.frames', { n: open.frames.length })}</summary>
            {logTable(open.frames.map((f) => ({ t: f.t, body: `${f.ms} ms` })))}
          </details>
          {open.replay && (
            <details>
              <summary>{t('reports.debug')}</summary>
              <pre dir="ltr" data-i18n-skip tabIndex={0}>
                {JSON.stringify({ seed: open.replay.config.seed, config: open.replay.config, step: open.step, actions: open.replay.actions }, null, 2)}
              </pre>
            </details>
          )}
        </article>
      )}
    </main>
  );
}

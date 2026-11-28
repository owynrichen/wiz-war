// In-app Library (wiz-war-3e3.10): browse every card, wizard and form, token and object, board piece,
// table piece and spell effect, with previews (art, 3D turntables and animations), backing data and art
// status. Deep links: /library/<section>/<id>.
import { CardFace } from './CardFace';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { newGame, viewFor } from '@wizwar/engine';
import { Board } from './Board';
import { artProgress, artStatus, findEntry, libraryEntries, matches, SECTIONS, type ArtFilter, type LibEntry, type LibSection } from './libraryData';
import { webglAvailable } from './viewMode';
import { formatDate, t } from './i18n';
import { navigate, sectionTitle as rulesTitle, type RulesSection } from './rulesData';

/** The rules section that explains each Library section (specs/006-rules-reference). */
const RULES_FOR: Partial<Record<LibSection, RulesSection>> = { cards: 'cards', boards: 'walls', objects: 'treasures', table: 'attacks' };

const Preview3D = lazy(() => import('./LibraryPreview3D'));

function parsePath(): { section: LibSection; id: string | null } {
  const [, , section, id] = location.pathname.split('/');
  const valid = SECTIONS.some((s) => s.id === section);
  return { section: valid ? (section as LibSection) : 'cards', id: valid && id ? decodeURIComponent(id) : null };
}

const sectionTitle = (id: LibSection) => t(`library.section.${id}`);

export default function Library({ onClose }: { onClose: () => void }) {
  const [{ section, id }, setRoute] = useState(parsePath);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ArtFilter>('all');
  useEffect(() => {
    const onPop = () => setRoute(parsePath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = (s: LibSection, i: string | null) => {
    history.pushState(null, '', `/library/${s}${i ? `/${encodeURIComponent(i)}` : ''}`);
    setRoute({ section: s, id: i });
  };
  const all = libraryEntries();
  const list = all.filter((e) => e.section === section && matches(e, query, filter));
  const groups = useMemo(() => {
    const m = new Map<string, LibEntry[]>();
    for (const e of list) m.set(e.group, [...(m.get(e.group) ?? []), e]);
    return [...m];
  }, [list]);
  const entry = id ? findEntry(section, id) : null;
  const progress = artProgress();

  return (
    <main className="library">
      <nav className="panel library-nav" aria-label={t('library.sections')}>
        <div className="row spread">
          <h2>{t('library.title')}</h2>
          <button onClick={onClose}>{t('common.back')}</button>
        </div>
        <ul>
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <button className={`menu-item ${s.id === section ? 'on' : ''}`} aria-current={s.id === section ? 'page' : undefined} onClick={() => go(s.id, null)}>
                {sectionTitle(s.id)} <span className="small">({all.filter((e) => e.section === s.id).length})</span>
              </button>
            </li>
          ))}
        </ul>
        <label className="small">
          {t('library.search')}
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('library.searchHint')} />
        </label>
        <label className="small">
          {t('library.artStatus')}
          <select value={filter} onChange={(e) => setFilter(e.target.value as ArtFilter)}>
            <option value="all">{t('library.status.all')}</option>
            <option value="needs-art">{t('library.status.needs-art')}</option>
            <option value="in-review">{t('library.status.in-review')}</option>
            <option value="approved">{t('library.status.approved')}</option>
          </select>
        </label>
        <p className="small muted" aria-label={t('library.progressLabel')}>
          {t('library.progress', progress)}
        </p>
      </nav>

      <section className="panel library-list" aria-label={t('library.listLabel', { section: sectionTitle(section), n: list.length })}>
        {!list.length && <p className="muted">{t('library.nothing')}</p>}
        {groups.map(([group, items]) => (
          <div key={group}>
            <h3>{group}</h3>
            <ul className="library-grid">
              {items.map((e) => (
                <li key={e.id}>
                  <button className={`library-item ${entry?.id === e.id ? 'on' : ''}`} aria-current={entry?.id === e.id ? 'true' : undefined} onClick={() => go(section, e.id)}>
                    {e.preview.type === 'image' ? <img src={encodeURI(e.preview.src)} alt="" loading="lazy" /> : <span className="library-icon" aria-hidden="true">{iconFor(e)}</span>}
                    <span>{e.name}</span>
                    <span className={`badge ${artStatus(e)}`}>{t(`library.status.${artStatus(e)}`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="panel library-detail" aria-live="polite">
        {entry ? <Detail entry={entry} go={go} /> : <p className="muted">{t('library.choose')}</p>}
      </section>
    </main>
  );
}

function iconFor(e: LibEntry): string {
  if (e.section === 'effects') return '✦';
  if (e.section === 'wizards') return '🧙';
  if (e.section === 'boards') return e.preview.type === 'layout' ? '▦' : '▮';
  if (e.section === 'table') return '◎';
  return '◆';
}

function Detail({ entry: e, go }: { entry: LibEntry; go: (s: LibSection, id: string) => void }) {
  return (
    <article>
      <h2>{e.name}</h2>
      <p className="muted small">
        {sectionTitle(e.section)} · {e.group}
      </p>
      {e.section === 'cards' ? (
        // the scan beside the card as the game draws it from data (specs/004-card-system)
        <div className="row library-card-compare">
          <figure>
            <PreviewView entry={e} />
            <figcaption className="small muted">{t('library.scan')}</figcaption>
          </figure>
          <figure>
            <CardFace defId={e.id} width={300} />
            <figcaption className="small muted">{t('library.drawn')}</figcaption>
          </figure>
        </div>
      ) : (
        <PreviewView entry={e} />
      )}
      {e.summary && <p>{e.summary}</p>}
      {RULES_FOR[e.section] && (
        <p className="small">
          <a
            className="library-rules-link"
            href={`/rules/${RULES_FOR[e.section]}`}
            onClick={(ev) => {
              ev.preventDefault();
              navigate(`/rules/${RULES_FOR[e.section]}`);
            }}
          >
            {t('rules.libraryLink', { section: rulesTitle(RULES_FOR[e.section]!) })}
          </a>
        </p>
      )}
      {e.related.length > 0 && (
        <p className="small">
          {t('library.seeAlso')}{' '}
          {e.related.map((r, i) => (
            <span key={`${r.section}/${r.id}`}>
              {i > 0 && ' · '}
              <a
                href={`/library/${r.section}/${encodeURIComponent(r.id)}`}
                onClick={(ev) => {
                  ev.preventDefault();
                  go(r.section, r.id);
                }}
              >
                {r.label}
              </a>
            </span>
          ))}
        </p>
      )}
      <h3>{t('library.artStatus')}</h3>
      {e.art.length ? (
        <table className="art-table small">
          <thead>
            <tr>
              <th scope="col">{t('library.col.asset')}</th>
              <th scope="col">{t('library.col.source')}</th>
              <th scope="col">{t('library.col.status')}</th>
              <th scope="col">{t('library.col.file')}</th>
              <th scope="col">{t('library.col.approval')}</th>
            </tr>
          </thead>
          <tbody>
            {e.art.map((a) => (
              <tr key={`${a.kind}:${a.id}`}>
                {/* asset ids, file paths and approvers are data, the same in every language */}
                <td data-i18n-skip>
                  {a.kind}:{a.id}
                </td>
                <td>{a.kind === 'model' && !a.model ? t('library.standIn') : t(`library.source.${a.source}`)}</td>
                <td>{t(`library.status.${a.status}`)}</td>
                <td data-i18n-skip>{a.model ?? a.image ?? '—'}</td>
                <td data-i18n-skip>{a.approval ? `${a.approval.by}, ${formatDate(new Date(a.approval.date), { dateStyle: 'medium' })}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small muted">{t('library.noAsset')}</p>
      )}
      <details>
        <summary>{t('library.gameData')}</summary>
        <pre className="library-data">{JSON.stringify(e.data, null, 2)}</pre>
      </details>
    </article>
  );
}

function PreviewView({ entry: e }: { entry: LibEntry }) {
  const p = e.preview;
  if (p.type === 'image') return <img className="library-art" src={encodeURI(p.src)} alt={t('library.artAlt', { name: e.name })} />;
  if (p.type === 'layout') return <Layout players={p.players} />;
  if (!webglAvailable()) return <p className="muted small">{t('library.noWebgl')}</p>;
  return (
    <Suspense fallback={<div className="library-stage muted">{t('library.loading3d')}</div>}>
      <Preview3D preview={p} name={e.name} />
    </Suspense>
  );
}

/** A full board as the game sets it up for 3 or 4 players. */
function Layout({ players }: { players: 3 | 4 }) {
  const view = useMemo(() => {
    const s = newGame({ seed: 7, side: 'A', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: t('library.player', { n: i + 1 }) })) });
    return viewFor(s, null);
  }, [players]);
  return (
    <div className="library-layout" role="img" aria-label={t('library.layout', { n: players })}>
      <Board view={view} highlights={new Set()} moveSquares={new Set()} onTarget={() => {}} me={null} />
    </div>
  );
}

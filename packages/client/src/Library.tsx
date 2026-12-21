// In-app Library (wiz-war-3e3.10): browse every card, wizard and form, token and object, board piece,
// table piece and spell effect, with previews (art, 3D turntables and animations), backing data and art
// status. Deep links: /library/<section>/<id>.
import { CardFace } from './CardFace';
import { Loading } from './ui';
import { hasIcon, iconUrl, illustrationUrl } from './cardRender';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { edgeSquares, newGame, viewFor } from '@wizwar/engine';
import { Board } from './Board';
import { music } from './audio';
import { SoundPreview } from './audio/viz/SoundPreview';
import { effectSounds, variantsOf } from './sfx';
import { artProgress, artStatus, findEntry, libraryEntries, matches, SECTIONS, type ArtFilter, type ExpansionFilter, type LibEntry, type LibSection } from './libraryData';
import { webglAvailable } from './viewMode';
import { cardName, formatDate, lang, languages, t } from './i18n';
import { DEFAULT_GUIDE } from './audio/voiceLines';
import { guideName, VoicePreview, voiceStatusText } from './LibraryVoice';
import { voiceGuides, voiceLocales, voiceRows, type VoiceRow } from './voiceLibrary';
import { GUIDE_CLIPS, VISEMES, type GuideClip, type Viseme } from './guide';
import { navigate, sectionTitle as rulesTitle, type RulesSection } from './rulesData';
import { usePhone } from './usePhone';
import SectionsJump from './SectionsJump';
import './library.css';
import './referenceScreen.css';
import type { MenuNav } from './Lobby';

/** The rules section that explains each Library section (specs/006-rules-reference). */
const RULES_FOR: Partial<Record<LibSection, RulesSection>> = {
  cards: 'cards',
  boards: 'walls',
  objects: 'treasures',
  table: 'attacks',
  'malefic-curses': 'maleficCurses',
  'bestial-forces': 'bestialForces',
  'classic-grimoire': 'classicGrimoire',
};

const Preview3D = lazy(() => import('./LibraryPreview3D'));
const GuideWizard = lazy(() => import('./GuideWizard'));

function parsePath(): { section: LibSection; id: string | null } {
  const [, , section, id] = location.pathname.split('/');
  const valid = SECTIONS.some((s) => s.id === section);
  return { section: valid ? (section as LibSection) : 'cards', id: valid && id ? decodeURIComponent(id) : null };
}

const sectionTitle = (id: LibSection) => t(`library.section.${id}`);

export default function Library({ onClose, nav }: { onClose: () => void; nav?: MenuNav }) {
  const [{ section, id }, setRoute] = useState(parsePath);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ArtFilter>('all');
  const [expansion, setExpansion] = useState<ExpansionFilter>('all');
  // Tutorial voice: which locale's captions and recordings, and which guide's voice
  const [voice, setVoice] = useState<VoiceFilter>(() => ({ locale: lang(), guide: DEFAULT_GUIDE }));
  const voiceByKey = useMemo(() => (section === 'voice' ? new Map(voiceRows(voice.locale, voice.guide).map((r) => [r.key, r])) : null), [section, voice]);
  useEffect(() => {
    const onPop = () => setRoute(parsePath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const phone = usePhone();
  const mainRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  // phones (wiz-war-830.7.5.6.6): the list and the detail are separate screens; Back from the detail returns to the
  // list where it was, with the entry still marked
  const listScroll = useRef<{ main: number; win: number; top: number | null } | null>(null);
  const fromList = useRef(false);
  const [lastId, setLastId] = useState<string | null>(id);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const go = (s: LibSection, i: string | null) => {
    if (phone && !id && i) {
      const tile = mainRef.current?.querySelector(`[data-entry="${CSS.escape(i)}"]`);
      listScroll.current = { main: mainRef.current?.scrollTop ?? 0, win: window.scrollY, top: tile?.getBoundingClientRect().top ?? null };
      fromList.current = true;
    }
    history.pushState(null, '', `/library/${s}${i ? `/${encodeURIComponent(i)}` : ''}`);
    setRoute({ section: s, id: i });
    if (i) setLastId(i);
  };
  const backToList = () => {
    if (fromList.current) {
      fromList.current = false;
      history.back();
      return;
    }
    history.replaceState(null, '', `/library/${section}`);
    setRoute({ section, id: null });
  };
  const showList = !phone || !id;
  useLayoutEffect(() => {
    if (!phone) return;
    const main = mainRef.current;
    if (id) {
      main?.scrollTo(0, 0);
      window.scrollTo(0, 0);
      return;
    }
    const saved = listScroll.current;
    if (!saved) return;
    listScroll.current = null;
    main?.scrollTo(0, saved.main);
    window.scrollTo(0, saved.win);
    const tile = () => main?.querySelector('.library-item.on') as HTMLElement | null;
    tile()?.focus({ preventScroll: true });
    // the list's lazy art may not be laid out yet: keep the chosen tile where it was on screen while it settles
    // (on a slow or busy phone the art can land seconds later: each shift keeps the watch going a little longer; while
    // the list is still too short to scroll back to the tile the offset persists, so the watch runs until it can)
    const start = performance.now();
    let until = start + 15000; // late art or a banner can land well after the first frames (a 20 px shift seconds later in CI)
    let raf = 0;
    const settle = () => {
      const el = tile();
      if (el && saved.top !== null) {
        const off = el.getBoundingClientRect().top - saved.top;
        if (Math.abs(off) > 1) {
          if (main && main.scrollHeight > main.clientHeight) main.scrollBy(0, off);
          else window.scrollBy(0, off);
          until = Math.min(start + 30000, Math.max(until, performance.now() + 1000));
        }
      }
      if (performance.now() < until) raf = requestAnimationFrame(settle);
    };
    // ...unless the player scrolls first
    const stop = () => cancelAnimationFrame(raf);
    const opts = { once: true, passive: true } as const;
    for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(ev, stop, opts);
    settle();
    return () => {
      stop();
      for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(ev, stop);
    };
  }, [phone, id]);
  const all = libraryEntries();
  const list = all.filter((e) => e.section === section && matches(e, query, filter, expansion));
  const groups = useMemo(() => {
    const m = new Map<string, LibEntry[]>();
    for (const e of list) m.set(e.group, [...(m.get(e.group) ?? []), e]);
    return [...m];
  }, [list]);
  const entry = id ? findEntry(section, id) : null;
  const marked = entry?.id ?? (phone ? lastId : null);
  const progress = artProgress();

  return (
    <main ref={mainRef} className={`library ref-screen ${phone ? 'phone' : ''} ${showList ? '' : 'phone-detail'}`}>
      {phone && !showList && (
        <div className="library-phone-bar row">
          <button className="library-phone-back" onClick={backToList}>
            {t('library.backToList', { section: sectionTitle(section) })}
          </button>
        </div>
      )}
      {showList && (
        <nav ref={navRef} className="panel library-nav" aria-label={t('library.sections')}>
          <div className="row spread">
            <h2>{t('library.title')}</h2>
            <div className="row">
              {nav && (
                <button className="chip rules-link" onClick={nav.openRules}>
                  {t('rules.link')}
                </button>
              )}
              <button onClick={onClose}>{t('common.back')}</button>
            </div>
          </div>
          {phone ? (
            <div className="row library-phone-controls">
              <label className="small library-phone-section">
                {t('library.sectionPicker')}
                <select value={section} onChange={(e) => go(e.target.value as LibSection, null)}>
                  {SECTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {sectionTitle(s.id)} ({all.filter((e) => e.section === s.id).length})
                    </option>
                  ))}
                </select>
              </label>
              <button className="chip" aria-expanded={filtersOpen} aria-controls="library-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                {t('library.filters')}
              </button>
            </div>
          ) : (
            <ul>
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <button className={`menu-item ${s.id === section ? 'on' : ''}`} aria-current={s.id === section ? 'page' : undefined} onClick={() => go(s.id, null)}>
                    {sectionTitle(s.id)} <span className="small">({all.filter((e) => e.section === s.id).length})</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(!phone || filtersOpen || query || filter !== 'all' || expansion !== 'all') && (
            <div id="library-filters" className="library-filters">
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
              {section === 'cards' && (
                <label className="small">
                  {t('library.expansion')}
                  <select value={expansion} onChange={(e) => setExpansion(e.target.value as ExpansionFilter)}>
                    <option value="all">{t('library.status.all')}</option>
                    <option value="base">{t('library.expansion.base')}</option>
                    <option value="malefic-curses">{t('expansion.malefic-curses')}</option>
                    <option value="bestial-forces">{t('expansion.bestial-forces')}</option>
                    <option value="classic-grimoire">{t('expansion.classic-grimoire')}</option>
                    <option value="ninth-deck">{t('wait.deck.ninth')}</option>
                  </select>
                </label>
              )}
              {section === 'voice' && <VoiceFilters value={voice} onChange={setVoice} rows={voiceByKey} />}
              <p className="small muted" aria-label={t('library.progressLabel')}>
                {t('library.progress', progress)}
              </p>
            </div>
          )}
        </nav>
      )}

      {phone && showList && <SectionsJump target={navRef} label={t('library.sectionPicker')} />}
      {showList && (
        <section className="panel library-list" aria-label={t('library.listLabel', { section: sectionTitle(section), n: list.length })}>
          {!list.length && <p className="muted">{t('library.nothing')}</p>}
          {groups.map(([group, items]) => (
            <div key={group}>
              <h3>{group}</h3>
              <ul className="library-grid">
                {items.map((e) => (
                  <li key={e.id}>
                    <button data-entry={e.id} className={`library-item ${marked === e.id ? 'on' : ''}`} aria-current={marked === e.id ? 'true' : undefined} onClick={() => go(section, e.id)}>
                      {e.section === 'voice' ? (
                        <VoiceItem row={voiceByKey?.get(e.id)} fallback={e.name} />
                      ) : e.preview.type === 'image' ? (
                        <img src={encodeURI(e.preview.src)} alt="" loading="lazy" />
                      ) : e.preview.type === 'card' ? (
                        <CardFace defId={e.preview.defId} width={90} decorative lazy />
                      ) : e.preview.type === 'note' && noteThumb(e.preview) ? (
                        <img className="library-note-thumb" src={noteThumb(e.preview)!} alt="" loading="lazy" decoding="async" />
                      ) : (
                        <span className="library-icon" aria-hidden="true">
                          {iconFor(e)}
                        </span>
                      )}
                      {e.section !== 'voice' && (
                        <>
                          <span>{e.name}</span>
                          <span className={`badge ${artStatus(e)}`}>{t(`library.status.${artStatus(e)}`)}</span>
                        </>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {(!phone || entry || id) && (
        <section className="panel library-detail" aria-live="polite">
          {entry ? <Detail entry={entry} go={go} voice={voice} /> : <p className="muted">{t('library.choose')}</p>}
        </section>
      )}
    </main>
  );
}

/** A rules note's or school's picture in the grid: its card illustration or its painted icon (school seal). */
function noteThumb(p: Extract<LibEntry['preview'], { type: 'note' }>): string | null {
  if (p.card) return illustrationUrl(p.card);
  return p.icon && hasIcon(p.icon) ? iconUrl(p.icon) : null;
}

function iconFor(e: LibEntry): string {
  if (e.section === 'effects') return '✦';
  if (e.section === 'wizards') return '🧙';
  if (e.section === 'boards') return e.preview.type === 'layout' ? '▦' : '▮';
  if (e.section === 'table') return '◎';
  if (e.section === 'sounds') return '♪';
  if (e.section === 'music') return '♫';
  if (e.section === 'voice') return '🗨';
  if (e.preview.type === 'note') return '§';
  return '◆';
}

/** The rules section an entry belongs to, at the paragraph a rules note quotes (/rules/<section>#<section>-p<n>). */
function rulesHref(e: LibEntry): string {
  const d = e.data as { rules?: string; paragraph?: number } | undefined;
  const section = RULES_FOR[e.section]!;
  return d?.paragraph && d.rules === section ? `/rules/${section}#${section}-p${d.paragraph}` : `/rules/${section}`;
}

function Detail({ entry: e, go, voice }: { entry: LibEntry; go: (s: LibSection, id: string) => void; voice: VoiceFilter }) {
  return (
    <article>
      {/* a voice line's caption is in its speech bubble */}
      <h2>{e.section === 'voice' ? t('library.voice.title') : e.name}</h2>
      <p className="muted small">
        {sectionTitle(e.section)} · {e.group}
      </p>
      <PreviewView entry={e} voice={voice} />
      {e.summary && <p>{e.summary}</p>}
      {e.notes?.map((n) => (
        <p key={n} className="muted small">
          {n}
        </p>
      ))}
      {e.section === 'effects' && effectSounds(e.id).length > 0 && (
        <>
          <h3>{t('library.sounds')}</h3>
          <SoundButtons ids={effectSounds(e.id)} />
        </>
      )}
      {RULES_FOR[e.section] && (
        <p className="small">
          <a
            className="library-rules-link"
            href={rulesHref(e)}
            onClick={(ev) => {
              ev.preventDefault();
              navigate(rulesHref(e));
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
                <td data-i18n-skip>{a.model ?? a.image ?? a.audio ?? '—'}</td>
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
        <pre className="library-data" tabIndex={0} aria-label={t('library.gameData')}>
          {JSON.stringify(e.data, null, 2)}
        </pre>
      </details>
    </article>
  );
}

function PreviewView({ entry: e, voice }: { entry: LibEntry; voice: VoiceFilter }) {
  const p = e.preview;
  if (p.type === 'voice') return <VoicePreview lineKey={p.key} locale={voice.locale} guide={voice.guide} />;
  if (p.type === 'image') return <img className="library-art" src={encodeURI(p.src)} alt={t('library.artAlt', { name: e.name })} />;
  if (p.type === 'card') return <CardFace defId={p.defId} width={300} className="library-art" />;
  if (p.type === 'token') return <TokenInContext token={p.token} src={p.src} name={e.name} />;
  if (p.type === 'layout') return <Layout players={p.players} />;
  if (p.type === 'sound') return <SoundButtons ids={p.ids} sprites />;
  if (p.type === 'music') return <MusicButtons id={p.id} layered={p.layered} />;
  if (p.type === 'note') {
    const art = p.card ? illustrationUrl(p.card) : null;
    if (art) return <img className="library-note-art" src={art} alt={t('library.noteArtAlt', { card: cardName(p.card!) })} width={313} height={179} loading="lazy" decoding="async" />;
    return p.icon && hasIcon(p.icon) ? <img className="library-note-icon" src={iconUrl(p.icon)} alt="" width={96} height={96} /> : null;
  }
  if (!webglAvailable()) return <p className="muted small">{t('library.noWebgl')}</p>;
  if (p.type === 'guide') return <GuidePreview name={e.name} model={p.model} />;
  return (
    <Suspense
      fallback={
        <div className="library-stage">
          <Loading variant="overlay" label={t('library.loading3d')} />
        </div>
      }
    >
      <Preview3D preview={p} name={e.name} />
    </Suspense>
  );
}

/** The tutorial guide with its clips and mouth shapes (the overlay drives the same component). */
function GuidePreview({ name, model }: { name: string; model?: string }) {
  const [clip, setClip] = useState<GuideClip>('idle');
  const [viseme, setViseme] = useState<Viseme>('rest');
  // a clip button replays its clip
  const [shot, setShot] = useState(0);
  return (
    <div>
      <div className="library-stage" role="img" aria-label={t('preview.ariaClip', { name, clip: t(`guide.clip.${clip}`) })}>
        <Suspense fallback={<Loading label={t('library.loading3d')} />}>
          <GuideWizard cue={shot} clip={clip} viseme={viseme} model={model} />
        </Suspense>
      </div>
      <div className="library-clips" role="group" aria-label={t('preview.animations')}>
        {GUIDE_CLIPS.map((c) => (
          <button key={c} className={`chip ${clip === c ? 'on' : ''}`} aria-pressed={clip === c} onClick={() => (setClip(c), setShot((n) => n + 1))}>
            {t(`guide.clip.${c}`)}
          </button>
        ))}
      </div>
      <div className="row" role="group" aria-label={t('preview.visemes')}>
        {VISEMES.map((v) => (
          <button key={v} className={`chip ${viseme === v ? 'on' : ''}`} aria-pressed={viseme === v} onClick={() => setViseme(v)}>
            {t(`guide.viseme.${v}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Play/stop for a music track, its waveform and spectrum and, for a gameplay loop, a toggle that fades its tension
 * layer in. */
function MusicButtons({ id, layered }: { id: string; layered: boolean }) {
  const [tense, setTense] = useState(false);
  useEffect(() => () => music.intensity(0), [id]);
  return (
    <div className="library-sounds">
      <SoundPreview key={id} id={id} music label={t(`library.music.${id}`)}>
        {layered && (
          <button
            className="small"
            aria-pressed={tense}
            onClick={() => {
              music.intensity(tense ? 0 : 1);
              setTense(!tense);
            }}
          >
            {t(tense ? 'library.musicCalm' : 'library.musicTense')}
          </button>
        )}
      </SoundPreview>
    </div>
  );
}

/**
 * Sound previews, each a play button with the clip's waveform and live spectrum (base names, shown by their first
 * variation, or with `sprites` exact sprite ids). Sounds play once audio is unlocked, which the click itself does.
 */
function SoundButtons({ ids, sprites }: { ids: string[]; sprites?: boolean }) {
  return (
    <div className="library-sounds">
      {ids.map((id, i) => (
        <SoundPreview key={id} id={sprites ? id : variantsOf(id)[0]} label={<>▶ {sprites && ids.length > 1 ? t('library.soundVariation', { n: i + 1 }) : t(`library.sound.${id}`)}</>} />
      ))}
    </div>
  );
}

/**
 * A painted 2D token beside a slice of the board where the game shows it (a cracked wall, a stunned wizard, a border
 * on fire), so it can be judged in context (wiz-war-830.7.6).
 */
function TokenInContext({ token, src, name }: { token: string; src: string; name: string }) {
  const scene = useMemo(() => {
    const s = newGame({ seed: 7, side: 'A', players: [0, 1].map((i) => ({ id: `p${i}`, name: t('library.player', { n: i + 1 }) })) });
    const me = s.players[0];
    const x = Math.max(0, Math.min(s.board.width - 3, me.pos.x - 1));
    const y = Math.max(0, Math.min(s.board.height - 3, me.pos.y - 1));
    // borders inside the 3x3 slice (both squares in it), nearest the wizard first
    const inside = (q: { x: number; y: number }) => q.x >= x && q.x < x + 3 && q.y >= y && q.y < y + 3;
    const dist = (key: string) => Math.min(...edgeSquares(key).map((q) => Math.abs(q.x - me.pos.x) + Math.abs(q.y - me.pos.y)));
    const edges = Object.values(s.board.edges)
      .filter((e) => edgeSquares(e.key).length === 2 && edgeSquares(e.key).every(inside))
      .sort((a, b) => dist(a.key) - dist(b.key));
    if (token === 'crack') {
      // printed and created walls show cracks in their models; doors take the markers
      const door = edges.find((e) => e.kind === 'door') ?? edges.find((e) => e.kind === 'open');
      if (door) Object.assign(door, { kind: 'door', cracks: 2, maxCracks: 3 });
    }
    if (token === 'wall-of-fire') {
      const open = edges.find((e) => e.kind === 'open');
      if (open) open.overlay = 'fire';
    }
    if (token === 'stun') me.stun = 2;
    return { view: viewFor(s, null), crop: { x, y, w: 3, h: 3 } };
  }, [token]);
  const onBoard = token === 'crack' || token === 'stun' || token === 'wall-of-fire';
  return (
    <div className="row wrap library-token">
      <figure>
        <img className="library-art" src={encodeURI(src)} alt={t('library.artAlt', { name })} />
        <figcaption className="small muted">{t('library.token.art')}</figcaption>
      </figure>
      <figure>
        {onBoard ? (
          <div className="library-token-board">
            <Board view={scene.view} highlights={new Set()} moveSquares={new Set()} onTarget={() => {}} me={null} crop={scene.crop} />
          </div>
        ) : token === 'card-back' ? (
          <div className="row library-token-cards">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card back painted" />
            ))}
          </div>
        ) : null}
        <figcaption className="small muted">{t(`library.token.context.${token}`)}</figcaption>
      </figure>
    </div>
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

interface VoiceFilter {
  locale: string;
  guide: string;
}

/** The Tutorial voice filters: guide and locale, with how many lines that pair has voiced. */
function VoiceFilters({ value, onChange, rows }: { value: VoiceFilter; onChange: (v: VoiceFilter) => void; rows: Map<string, VoiceRow> | null }) {
  const names = new Map(languages().map((l) => [l.tag, l.name]));
  const all = rows ? [...rows.values()] : [];
  return (
    <>
      <label className="small">
        {t('library.voice.guide')}
        <select value={value.guide} onChange={(e) => onChange({ ...value, guide: e.target.value })}>
          {voiceGuides().map((g) => (
            <option key={g} value={g}>
              {guideName(g)}
            </option>
          ))}
        </select>
      </label>
      <label className="small">
        {t('library.voice.locale')}
        <select value={value.locale} onChange={(e) => onChange({ ...value, locale: e.target.value })}>
          {voiceLocales(languages().map((l) => l.tag)).map((l) => (
            <option key={l} value={l}>
              {names.get(l) ?? l}
            </option>
          ))}
        </select>
      </label>
      <p className="small muted">{t('library.voice.voicedCount', { n: all.filter((r) => r.entry).length, total: all.length })}</p>
    </>
  );
}

/** A voice line in the list: its caption in the chosen locale and its duration (or captions only). */
function VoiceItem({ row, fallback }: { row: VoiceRow | undefined; fallback: string }) {
  return (
    <>
      <span className="library-voice-caption">{row?.caption ?? fallback}</span>
      {row && <span className={`badge ${row.entry ? 'approved' : 'needs-art'}`}>{voiceStatusText(row)}</span>}
    </>
  );
}

import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { OFFLINE_MODE, switchMode } from './offline/mode';
import { hotseatNames, setHotseatNames } from './offline/hotseat';
import type { Api, St } from './App';
import type { MatchSettings, MatchSummary } from './net';
import type { ReplaySource } from './Replay';
import { defaultLook } from './wizardLook';
import { formatList, formatNumber, lang, languages, setLocale, t } from './i18n';
import { MenuShell } from './MenuShell';
import { shouldShowTour, TOUR_EVENT, tourState } from './menuTourState';
import { SettingsButton } from './SettingsButton';
import { Button } from './ui';

/** The app's links the main menu shows as gems (App.tsx owns the screens they open). */
export interface MenuNav {
  openLibrary: () => void;
  openRules: () => void;
  /** About & Credits (wiz-war-d05) */
  openCredits?: () => void;
  /** the Card Workshop (specs/012-card-creator) */
  openWorkshop?: () => void;
  /** start a tutorial (basic or advanced) */
  openTutorial?: (id: string) => void;
  /** board view toggle, version and the like */
  footer?: ReactNode;
}

type Section = 'play' | 'join' | 'wizard' | 'replays' | 'tutorial';

const LookPicker = lazy(() => import('./LookPicker'));
// custom card packs (specs/012-card-creator): their preview before joining
const MatchPackPreview = lazy(() => import('./packs/MatchPackPreview'));
const GuidePicker = lazy(() => import('./GuidePicker'));
const TUTORIAL_KEY = 'wizwar.tutorial.done';
const finishedTutorials = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(TUTORIAL_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};

export const SCHOOLS = ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'];

export function Lobby({ st, api, onReplay, nav }: { st: St; api: Api; onReplay?: (src: ReplaySource) => void; nav?: MenuNav }) {
  const [section, setSection] = useState<Section>('play');
  const [packFor, setPackFor] = useState<{ m: MatchSummary; join: boolean } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const finished = st.lobby.filter((m) => m.status === 'finished');
  const openFile = async (file: File | undefined) => {
    if (!file || !onReplay) return;
    try {
      const rec = JSON.parse(await file.text());
      const { isReplayRecord } = await import('@wizwar/engine');
      if (!isReplayRecord(rec)) throw new Error(t('lobby.replays.notReplay'));
      setFileError(null);
      onReplay({ record: rec });
    } catch (e) {
      setFileError((e as Error).message);
    }
  };
  const [name, setName] = useState(st.name);
  const [picking, setPicking] = useState(false);
  const look = st.look ?? (st.guestId ? defaultLook(st.guestId) : null);
  const [settings, setSettings] = useState<Partial<MatchSettings>>({
    name: t('lobby.create.defaultName', { name: st.name || t('lobby.wizard.defaultName') }),
    maxPlayers: 4,
    side: 'A',
    aiFill: 'tactical',
  });
  // offline pass-and-play: the names of the other players on this device (offline/hotseat.ts)
  const [local, setLocal] = useState<string[]>(() => (OFFLINE_MODE ? hotseatNames() : []));
  const open = st.lobby.filter((m) => m.status === 'lobby');
  const playing = st.lobby.filter((m) => m.status === 'playing');

  const resume = playing.find((m) => m.seats.some((x) => x.guestId === st.guestId));
  const gem = (id: Section, label: string) => (
    <Button key={id} data-tour={id} pressed={section === id} aria-controls="menu-sheet" onClick={() => setSection(id)}>
      {label}
    </Button>
  );
  const buttons = (
    <>
      {gem('play', t('lobby.menu.play'))}
      {nav?.openTutorial && gem('tutorial', t('lobby.menu.tutorial'))}
      {gem('join', open.length + playing.length ? t('lobby.menu.joinN', { n: open.length + playing.length }) : t('lobby.menu.join'))}
      {gem('wizard', t('lobby.menu.wizard'))}
      {gem('replays', t('lobby.replays.title'))}
      {nav && (
        <Button className="library-link" data-tour="library" onClick={nav.openLibrary}>
          {t('app.library')}
        </Button>
      )}
      {nav?.openWorkshop && (
        <Button className="workshop-link" onClick={nav.openWorkshop}>
          {t('app.workshop')}
        </Button>
      )}
      {nav && (
        <Button className="rules-link" data-tour="rules" onClick={nav.openRules}>
          {t('rules.link')}
        </Button>
      )}
      {nav?.openCredits && (
        <Button className="credits-link" data-tour="credits" onClick={nav.openCredits}>
          {t('app.credits')}
        </Button>
      )}
      <SettingsButton gem />
      {/* specs/017-offline-play: the in-browser host (vs AI, pass-and-play), or back to the server */}
      <Button className="offline-link" onClick={() => switchMode(!OFFLINE_MODE)}>
        {t(OFFLINE_MODE ? 'lobby.menu.playOnline' : 'lobby.menu.playOffline')}
      </Button>
      <Button disabled={!resume} onClick={() => resume && api.join(resume.id)}>
        {resume ? t('lobby.menu.resume') : t('lobby.menu.resumeNone')}
      </Button>
    </>
  );

  const tour = useMenuTour(st.connected);
  return (
    <>
      {tour}
      {packFor && (
        <Suspense fallback={null}>
          <MatchPackPreview
            match={packFor.m}
            join={packFor.join}
            onJoin={() => {
              api.join(packFor.m.id);
              setPackFor(null);
            }}
            onClose={() => setPackFor(null)}
          />
        </Suspense>
      )}
      <MenuShell
        label={t('lobby.menu.label')}
        greeting={st.connected ? t('lobby.menu.greeting', { name: st.name }) : t('app.reconnecting')}
        buttons={buttons}
        footer={
          <>
            {nav?.footer}
            <p className="menu-credit small" style={{ margin: 0, textAlign: 'center' }}>
              {t('app.creditLine', { designer: 'Tom Jolly' })}
            </p>
          </>
        }
        sheetLabel={t(`lobby.menu.${section}`)}
      >
        <div id="menu-sheet">
          {section === 'wizard' && (
            <section className="panel">
              <h2>{t('lobby.wizard.title')}</h2>
              <form
                className="row wrap wizard-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  api.rename(name.trim() || t('lobby.wizard.defaultName'));
                }}
              >
                <label className="grow">
                  {t('lobby.wizard.name')}
                  <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
                </label>
                <button type="submit">{t('lobby.wizard.save')}</button>
                <button type="button" aria-expanded={picking} disabled={!look} onClick={() => setPicking((p) => !p)}>
                  {t('lobby.wizard.appearance')}
                </button>
              </form>
              <label className="row">
                {t('lang.label')}
                <select
                  value={lang()}
                  onChange={(e) => {
                    // every screen (and cached card images) reads the language when it draws: reload into it
                    setLocale(e.target.value);
                    api.setLang(e.target.value);
                    // give the message a moment to leave before the page goes
                    setTimeout(() => location.reload(), 150);
                  }}
                >
                  {languages().map((l) => (
                    <option key={l.tag} value={l.tag}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              {picking && look && (
                <Suspense fallback={<p className="muted small">{t('lobby.wizard.loadingPicker')}</p>}>
                  <LookPicker look={look} onChange={api.setLook} onClose={() => setPicking(false)} />
                </Suspense>
              )}
            </section>
          )}

          {section === 'play' && (
            <section className="panel">
              <h2>{t('lobby.create.title')}</h2>
              <form
                className="grid2"
                onSubmit={(e) => {
                  e.preventDefault();
                  // pass-and-play (offline): the other players here join from their own connections, and no clocks run
                  const others = OFFLINE_MODE ? local.slice(0, Math.min(local.length, (settings.maxPlayers ?? 4) - 1)) : [];
                  if (OFFLINE_MODE) setHotseatNames(others.map((n, i) => n.trim() || t('lobby.hotseat.name', { n: i + 2 })));
                  api.create(others.length ? { ...settings, turnSeconds: 0, responseSeconds: 0 } : settings);
                }}
              >
                <label>
                  {t('lobby.create.matchName')}
                  <input value={settings.name ?? ''} maxLength={40} onChange={(e) => setSettings({ ...settings, name: e.target.value })} />
                </label>
                <label>
                  {t('lobby.create.players')}
                  <select value={settings.maxPlayers} onChange={(e) => setSettings({ ...settings, maxPlayers: Number(e.target.value) })}>
                    {[2, 3, 4].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('lobby.create.side')}
                  <select value={settings.side} onChange={(e) => setSettings({ ...settings, side: e.target.value as 'A' | 'B' })}>
                    <option value="A">{t('lobby.create.sideA')}</option>
                    <option value="B">{t('lobby.create.sideB')}</option>
                  </select>
                </label>
                <label>
                  {t('lobby.create.fill')}
                  <select value={settings.aiFill ?? 'none'} onChange={(e) => setSettings({ ...settings, aiFill: e.target.value === 'none' ? null : (e.target.value as any) })}>
                    <option value="casual">{t('lobby.create.fillCasual')}</option>
                    <option value="tactical">{t('lobby.create.fillTactical')}</option>
                    <option value="competitive">{t('lobby.create.fillCompetitive')}</option>
                    <option value="none">{t('lobby.create.fillNone')}</option>
                  </select>
                </label>
                {OFFLINE_MODE && (
                  <>
                    <label>
                      {t('lobby.hotseat.players')}
                      <select value={local.length + 1} onChange={(e) => setLocal(Array.from({ length: Number(e.target.value) - 1 }, (_, i) => local[i] ?? ''))}>
                        {Array.from({ length: settings.maxPlayers ?? 4 }, (_, i) => (
                          <option key={i} value={i + 1}>
                            {i ? formatNumber(i + 1) : t('lobby.hotseat.solo')}
                          </option>
                        ))}
                      </select>
                    </label>
                    {local.map((n, i) => (
                      <label key={i}>
                        {t('lobby.hotseat.name', { n: i + 2 })}
                        <input value={n} maxLength={24} onChange={(e) => setLocal(local.map((x, j) => (j === i ? e.target.value : x)))} />
                      </label>
                    ))}
                    {local.length > 0 && <p className="span2 muted small">{t('lobby.hotseat.note')}</p>}
                  </>
                )}
                <div className="span2 row end">
                  <Button type="submit" className="primary">
                    {t('lobby.create.submit')}
                  </Button>
                </div>
              </form>
            </section>
          )}

          {section === 'join' && (
            <section className="panel span-all">
              <h2>{t('lobby.open.title')}</h2>
              {open.length === 0 && <p className="muted">{t('lobby.open.none')}</p>}
              <ul className="matchlist">
                {open.map((m) => (
                  <li key={m.id}>
                    <div>
                      <strong data-i18n-skip>{m.name}</strong>
                      <div className="muted small">{t('lobby.open.seated', { seated: m.seats.filter((s) => s.kind !== 'open').length, seats: m.seats.length, side: m.settings.side })}</div>
                      {!!m.settings.expansions?.length && (
                        <div className="small" data-testid="expansion-badge">
                          <span className="custom-badge">{t('lobby.expansions.badge', { names: m.settings.expansions.map((e) => t(`expansion.${e}`)).join(', ') })}</span>
                        </div>
                      )}
                      {m.settings.deck === 'ninth-edition' && (
                        <div className="small" data-testid="deck-badge">
                          <span className="custom-badge">{t('lobby.badge.ninthDeck')}</span>
                        </div>
                      )}
                      {m.custom && (
                        <div className="small">
                          <span className="custom-badge">{t('lobby.custom.badge', { name: m.custom.name, n: m.custom.count })}</span>{' '}
                          <button className="small" onClick={() => setPackFor({ m, join: false })}>
                            {t('lobby.custom.view')}
                          </button>
                        </div>
                      )}
                    </div>
                    <button onClick={() => (m.custom ? setPackFor({ m, join: true }) : api.join(m.id))}>{t('lobby.open.join')}</button>
                  </li>
                ))}
              </ul>
              {playing.length > 0 && (
                <>
                  <h3>{t('lobby.playing.title')}</h3>
                  <ul className="matchlist">
                    {playing.map((m) => (
                      <li key={m.id}>
                        <div>
                          <strong data-i18n-skip>{m.name}</strong>
                          <div className="muted small">{formatList(m.seats.map((s) => s.name ?? ''))}</div>
                        </div>
                        <button onClick={() => api.join(m.id)}>{m.seats.some((s) => s.guestId === st.guestId) ? t('lobby.playing.rejoin') : t('lobby.playing.watch')}</button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          {section === 'tutorial' && nav?.openTutorial && (
            <section className="panel tutorial-menu">
              <h2>{t('lobby.tutorial.menu.title')}</h2>
              <p className="muted small">{t('lobby.tutorial.menu.intro')}</p>
              {(['basic', 'advanced', 'malefic-curses', 'bestial-forces'] as const).map((id) => {
                const done = finishedTutorials().includes(id);
                return (
                  <div key={id} className="tutorial-choice row wrap" data-tutorial-id={id}>
                    <div className="grow">
                      <h3>
                        {t(`lobby.tutorial.menu.${id}Title`)} {done && <span className="tag">{t('lobby.tutorial.menu.done')}</span>}
                      </h3>
                      <p className="small">{t(`lobby.tutorial.menu.${id}`)}</p>
                      {id !== 'basic' && !finishedTutorials().includes('basic') && <p className="small muted">{t('lobby.tutorial.menu.suggested')}</p>}
                    </div>
                    <Button
                      className={id === 'basic' ? 'primary' : ''}
                      aria-label={t('lobby.tutorial.menu.start', { title: t(`lobby.tutorial.menu.${id}Title`) })}
                      onClick={() => nav.openTutorial!(id)}
                    >
                      {t(`lobby.tutorial.menu.${id}Title`)}
                    </Button>
                  </div>
                );
              })}
              {/* the guide after the tutorials, so Start shows without scrolling on a phone (wiz-war-n7h) */}
              <Suspense fallback={null}>
                <GuidePicker />
              </Suspense>
            </section>
          )}
          {section === 'replays' && (
            <section className="panel span-all">
              <h2>{t('lobby.replays.title')}</h2>
              {finished.length > 0 ? (
                <ul className="matchlist">
                  {finished.map((m) => (
                    <li key={m.id}>
                      <div>
                        <strong data-i18n-skip>{m.name}</strong>
                        <div className="muted small">
                          {formatList(m.seats.map((s) => s.name ?? ''))}
                          {m.winner && ` · ${t('lobby.replays.won', { name: m.seats.find((s) => s.playerId === m.winner)?.name })}`}
                        </div>
                      </div>
                      <button onClick={() => onReplay?.({ matchId: m.id })}>{t('lobby.replays.watch')}</button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">{t('lobby.replays.none')}</p>
              )}
              <label className="file">
                {t('lobby.replays.open')}
                <input type="file" accept="application/json,.json" onChange={(e) => openFile(e.target.files?.[0])} />
              </label>
              {fileError && <p className="small error-text">{fileError}</p>}
            </section>
          )}
        </div>
      </MenuShell>
    </>
  );
}

const MenuTour = lazy(() => import('./MenuTour'));

/** Anything still loading or open over the menu: the tutor waits for it (wiz-war-hmf). */
const busy = () => document.readyState !== 'complete' || !!document.querySelector('dialog[open], [aria-busy="true"], .center.muted');

/**
 * The main menu tour (menuTourState.ts): on a first visit, and again from Settings > Gameplay "Replay menu tour", once the
 * menu has settled (connected, nothing loading, no dialog open). Lazy: nothing but this check is on the first screen.
 */
function useMenuTour(connected: boolean): ReactNode {
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState(() => shouldShowTour(tourState()));
  useEffect(() => {
    const on = () => setWanted(true);
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, []);
  useEffect(() => {
    if (!wanted || open || !connected) return;
    let alive = true;
    const id = setInterval(() => {
      if (!alive || busy()) return;
      void document.fonts?.ready.then(() => alive && !busy() && (setOpen(true), setWanted(false)));
    }, 500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [wanted, open, connected]);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <MenuTour onClose={() => setOpen(false)} />
    </Suspense>
  );
}

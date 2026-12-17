import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNet } from './net';
import { wsTransport } from './transport';
import { localTransport } from './offline/localHost';
import { OFFLINE_MODE, switchMode } from './offline/mode';
import { useHotseat } from './offline/hotseat';
import { reloadForUpdate, swActive, useOnline, useUpdateWaiting } from './offline/pwa';
import { noteServedClient, promptNow, useUpdateReason } from './appUpdate';
import { CLIENT_VERSION } from './version';
import { useViewMode } from './viewMode';
import { prefetchAllowed, whenIdle } from './idlePrefetch';
import { deviceSignals, HINT_KEY, lowPerfReasons, markHintShown, shouldSuggest2D, VIEW_KEY } from './viewHint';
import { Lobby } from './Lobby';
import type { ReplaySource } from './Replay';
import { ensureExpansions, ensureSchools, expansionsLoaded, schoolsLoaded, schoolsOf } from './expansions';
import type { ExpansionId } from '@wizwar/engine/src/types.js';
import type { GameView } from '@wizwar/engine';
import { ensureEngineText, t } from './i18n';
import { SettingsButton } from './SettingsButton';
import { Loading, Button, Dialog, Screen, screenTransition, Toast, ToastRegion } from './ui';
import { MUSIC, useScreenMusic } from './music';
import { count, deviceContext, uxEvent } from './telemetry';
import { onHang, onSlow, openReport, watchHangs, where, type HangKind, type SlowKind } from './diagnostics';

// only the lobby is on the first screen: the game, waiting room and replay viewer load when they are needed, with the
// cards' text and the engine's messages (ensureEngineText: wiz-war-pjh.5; fetched while the menu is idle)
const withText = <T,>(p: Promise<T>) => Promise.all([p, ensureEngineText()]).then(([m]) => m);
const loadGame = () => withText(import('./Game'));
const Game = lazy(() => loadGame().then((m) => ({ default: m.Game })));
const WaitingRoom = lazy(() => withText(import('./WaitingRoom')).then((m) => ({ default: m.WaitingRoom })));
const ReplayViewer = lazy(() => withText(import('./Replay')).then((m) => ({ default: m.ReplayViewer })));
// the Library lists the expansion cards too: their code loads with it (wiz-war-pjh.5)
const Library = lazy(() => withText(Promise.all([import('./Library'), ensureExpansions()]).then(([m]) => m)));
// the rules' Malefic Curses figures draw expansion cards (wiz-war-pjh.3)
const Rules = lazy(() => withText(Promise.all([import('./Rules'), ensureExpansions()]).then(([m]) => m)));
const Credits = lazy(() => import('./Credits'));
const Workshop = lazy(() => withText(Promise.all([import('./workshop/Workshop'), ensureExpansions()]).then(([m]) => m)));
const TutorialGame = lazy(() => withText(import('./TutorialGame')));
const ViewHintDialog = lazy(() => import('./ViewHintDialog'));
const SlowOffer = lazy(() => import('./SlowOffer'));
const ReportsAdmin = lazy(() => withText(import('./report/ReportsAdmin')));
/** Once the first screen has loaded and the menu is idle: the cards' text, so no screen waits for it. */
const idle = (f: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 3000 }) : setTimeout(f, 500));
const afterLoad = (f: () => void) => (document.readyState === 'complete' ? idle(f) : addEventListener('load', () => idle(f), { once: true }));
const inLibrary = () => location.pathname.startsWith('/library');
const inRules = () => location.pathname.startsWith('/rules');
/** pass-and-play's hand-off screen (specs/017-offline-play): only offline, its own chunk */
const HandOff = lazy(() => import('./offline/HandOff').then((m) => ({ default: m.HandOff })));
/** /credits: About & Credits (wiz-war-d05); the settings menu opens it with a pushState and a popstate */
const inCredits = () => location.pathname.startsWith('/credits');
/** /workshop: the Card Workshop (specs/012-card-creator) */
const inWorkshop = () => location.pathname.startsWith('/workshop') || new URLSearchParams(location.search).has('cards');
/** /tutorial/basic, /tutorial/advanced, /tutorial/malefic-curses or /tutorial/bestial-forces: a tutorial, played in the browser (TutorialGame.tsx) */
const tutorialAt = () => /^\/tutorial\/(basic|advanced|malefic-curses|bestial-forces)\/?$/.exec(location.pathname)?.[1] ?? null;
/** A screen change the player asked for: inside a view transition where there is one (ui/motion.ts). */
const go = (update: () => void) => screenTransition(() => flushSync(update));

export function App() {
  // offline pass-and-play shows whichever player on this device must act (offline/hotseat.ts); otherwise the one connection
  const { st, api, handOff } = useHotseat(useNet(OFFLINE_MODE ? localTransport : wsTransport));
  const updateWaiting = useUpdateWaiting();
  const updateReason = useUpdateReason();
  const [updateLater, setUpdateLater] = useState(false);
  useEffect(() => noteServedClient(st.servedClientVersion), [st.servedClientVersion]);
  const online = useOnline();
  const viewMode = useViewMode();
  const [library, setLibrary] = useState(inLibrary);
  const [rules, setRules] = useState(inRules);
  const [credits, setCredits] = useState(inCredits);
  const [workshop, setWorkshop] = useState(inWorkshop);
  const [tutorial, setTutorial] = useState(tutorialAt);
  // a new run each time a tutorial starts (also when going from Basic straight into Advanced)
  const [tutorialRun, setTutorialRun] = useState(0);
  useEffect(() => {
    const onPop = () =>
      go(() => {
        setLibrary(inLibrary());
        setRules(inRules());
        setCredits(inCredits());
        setWorkshop(inWorkshop());
        // the rules open over a tutorial (/rules/... while it runs) and close back to it
        if (!inRules() && !inCredits()) setTutorial(tutorialAt());
      });
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const openLibrary = (open: boolean) =>
    go(() => {
      history.pushState(null, '', open ? '/library/cards' : '/');
      setLibrary(open);
      setRules(false);
      if (open) setTutorial(null);
    });
  const openRules = (open: boolean) =>
    go(() => {
      history.pushState(null, '', open ? '/rules/overview' : tutorial ? `/tutorial/${tutorial}` : '/');
      setRules(open);
      setLibrary(false);
      setCredits(false);
    });
  const openCredits = (open: boolean) =>
    go(() => {
      history.pushState(null, '', open ? '/credits' : tutorial ? `/tutorial/${tutorial}` : '/');
      setCredits(open);
      setRules(false);
      setLibrary(false);
    });
  const openWorkshop = (open: boolean) =>
    go(() => {
      history.pushState(null, '', open ? '/workshop' : '/');
      setWorkshop(open);
      setLibrary(false);
      setRules(false);
      setCredits(false);
    });
  const openTutorial = (id: string | null) =>
    go(() => {
      history.pushState(null, '', id ? `/tutorial/${id}` : '/');
      setTutorial(id);
      setTutorialRun((n) => n + 1);
      setRules(false);
      setLibrary(false);
    });
  const [replay, setReplay] = useState<ReplaySource | null>(() => {
    const id = new URLSearchParams(location.search).get('replay');
    return id ? { matchId: id } : null;
  });
  // the admin problem-report viewer (wiz-war-3e3.16): /?reports
  const [admin, setAdmin] = useState(() => new URLSearchParams(location.search).has('reports'));
  const closeReplay = () =>
    go(() => {
      setReplay(null);
      if (location.search.includes('replay=')) history.replaceState(null, '', '/');
    });
  // invite links: /?join=<matchId>
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('join');
    if (st.guestId && id) {
      api.join(id);
      history.replaceState(null, '', '/');
    }
  }, [st.guestId]); // eslint-disable-line react-hooks/exhaustive-deps
  const playing = !!(st.match && st.view && st.match.status === 'playing') || !!tutorial;
  // a match with a custom card pack (specs/012-card-creator): its cards are fetched and installed before the table
  const customMatch = st.match?.custom && st.match.status !== 'lobby' ? st.match.id : null;
  const [cardsFor, setCardsFor] = useState<string | null>(null);
  // offline (specs/017-offline-play, Workshop drafts): the in-browser host sends the pack in the view's config
  const offlinePack = OFFLINE_MODE ? (st.view?.config.customCards ?? null) : null;
  useEffect(() => {
    if (!customMatch || cardsFor === customMatch) return;
    if (OFFLINE_MODE) {
      if (offlinePack) void import('./packs/matchCards').then((x) => x.installOfflinePack(offlinePack)).then(() => setCardsFor(customMatch));
      return;
    }
    void import('./packs/matchCards').then((x) => x.loadMatchCards(customMatch)).then(() => setCardsFor(customMatch));
  }, [customMatch, cardsFor, offlinePack]);
  // the idle head start only: a failure (the page left mid-load) is not an error, the screen that needs it loads it
  useEffect(() => void afterLoad(() => void ensureEngineText().catch(() => {})), []);
  // in the waiting room: the game screen and the rules engine, so the table opens at once (wiz-war-pjh.5)
  useEffect(() => {
    if (st.match) void loadGame().catch(() => {}); // a head start: the game screen loads it again if this failed
  }, [st.match?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // fetch the match's models from the waiting room on, most needed first (wiz-war-8ew.38)
  // only in 3D: the 2D board fetches the models of the pieces it draws, when it draws them (wiz-war-5aux). The 3D chunk
  // and the models wait for an idle moment, and not at all on Save-Data or a 2g link (wiz-war-kj58)
  const want3d = viewMode.mode === '3d';
  useEffect(() => {
    if (!st.match || !want3d) return;
    const view = st.view ?? null;
    const seat = st.seat ?? null;
    const go = () => {
      if (!view && !prefetchAllowed()) return;
      void import('./matchModels').then((m) => m.prefetchMatchModels(view, seat, true)).catch(() => {});
    };
    return whenIdle(go);
  }, [st.match?.id, st.view, want3d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // the waiting room: the 3D chunk (three.js and the board) at low priority
    if (st.match && want3d && !st.view && prefetchAllowed())
      return whenIdle(() => {
        import('./Board3D').catch(() => {});
      });
  }, [st.match?.id, want3d]); // eslint-disable-line react-hooks/exhaustive-deps
  // a match with expansion schools shows once those schools' code is in (wiz-war-pjh.5); until then the menu stays up.
  // The waiting room already fetches the chosen schools (or every school of the match's expansions when they're
  // random), so the table usually opens at once.
  const matchExp: ExpansionId[] = st.match?.settings.deck ? ['classic-grimoire'] : (st.match?.settings.expansions ?? []);
  const matchSchoolList = st.view?.schools ?? (matchExp.length ? (st.match?.settings.schools ?? schoolsOf(matchExp)) : []);
  const needExp = matchExp.length > 0;
  const expKey = matchSchoolList.join(',');
  const [expReadyFor, setExpReadyFor] = useState<string | null>(() => (schoolsLoaded(matchSchoolList) ? expKey : null));
  const expReady = expReadyFor === expKey || schoolsLoaded(matchSchoolList);
  useEffect(() => {
    if (needExp && !expReady) void ensureSchools(matchSchoolList).then(() => setExpReadyFor(expKey));
  }, [needExp, expReady, expKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // an expansion lesson (wiz-war-pjh.3) waits for the expansion code the same way
  const tutExp: ExpansionId[] = tutorial === 'malefic-curses' || tutorial === 'bestial-forces' ? [tutorial] : [];
  const tutorialNeedsExp = tutExp.length > 0;
  const [tutExpFor, setTutExpFor] = useState<string | null>(null);
  const tutExpReady = tutExpFor === tutorial || expansionsLoaded(tutExp);
  useEffect(() => {
    if (tutorialNeedsExp && !tutExpReady) void ensureExpansions(tutExp).then(() => setTutExpFor(tutorial));
  }, [tutorialNeedsExp, tutExpReady, tutorial]); // eslint-disable-line react-hooks/exhaustive-deps
  const inGame = !!tutorial || (!library && !replay && !(rules && !playing) && !!(st.guestId && st.match && st.view && st.match.status !== 'lobby') && (!needExp || expReady));
  // the match picks its own music (Game.tsx); the Library's Music section plays its own previews
  // a device likely to struggle with 3D is offered 2D once, before its first match or tutorial (wiz-war-egf); the
  // board under it stays 2D until the player answers
  const [viewHint, setViewHint] = useState<'pending' | 'open' | 'done'>('pending');
  useEffect(() => {
    if (viewHint !== 'pending' || !inGame || replay || library) return;
    const cls = String(deviceContext()['wizwar.device.class']);
    const open = shouldSuggest2D({
      view: localStorage.getItem(VIEW_KEY),
      hint: localStorage.getItem(HINT_KEY),
      canUse3D: viewMode.canUse3D,
      tier: new URLSearchParams(location.search).get('deviceTier'),
      low: () => lowPerfReasons(deviceSignals(cls === 'phone')).length > 0,
    });
    setViewHint(open ? 'open' : 'done');
    if (open) {
      markHintShown();
      count('wizwar.client.view_hint', 1, { 'wizwar.view_hint.action': 'shown', 'wizwar.device.class': cls });
      uxEvent('wizwar.ux.viewHint', { 'wizwar.viewHint.action': 'shown' });
    }
  }, [viewHint, inGame, replay, library, viewMode.canUse3D]);
  const chooseView = (view: '2d' | '3d') => {
    viewMode.setMode(view);
    setViewHint('done');
    setSlowOffer((o) => (o === 'open' ? 'used' : o));
    count('wizwar.client.view_hint', 1, { 'wizwar.view_hint.action': view, 'wizwar.device.class': String(deviceContext()['wizwar.device.class']) });
    uxEvent('wizwar.ux.viewHint', { 'wizwar.viewHint.action': view });
  };
  const view3d = viewMode.mode === '3d' && !(inGame && viewHint !== 'done');
  // after a freeze or slow frames on the 3D board, a toast offers the same dialog, if it was never shown (wiz-war-iyf);
  // the checks and the toast are their own chunk (SlowOffer.tsx), loaded on the first slow report
  const [slowOffer, setSlowOffer] = useState<SlowKind | 'open' | 'used' | null>(null);
  const offerState = useRef({ view3d, inGame });
  offerState.current = { view3d, inGame };
  useEffect(() => {
    const offer = (kind: SlowKind) => offerState.current.view3d && offerState.current.inGame && setSlowOffer((o) => o ?? kind);
    // e2e: slow frames are never reported under automation, so the check raises one this way
    if (navigator.webdriver) Object.assign(window, { __wizwarSlow: offer });
    return onSlow(offer);
  }, []);
  useScreenMusic(inGame || library ? null : st.match && !replay && !rules ? MUSIC.lobby : MUSIC.menu);
  const viewToggle = (
    <div className="view-toggle" role="group" aria-label={t('app.boardView')}>
      {(['2d', '3d'] as const).map((m) => (
        <button
          key={m}
          className={`chip ${viewMode.mode === m ? 'on' : ''}`}
          aria-pressed={viewMode.mode === m}
          disabled={m === '3d' && !viewMode.canUse3D}
          title={m === '3d' && !viewMode.canUse3D ? t(viewMode.webgl ? 'app.no3dSetting' : 'app.no3d') : t('app.showBoard', { mode: m.toUpperCase() })}
          onClick={() => viewMode.setMode(m)}
        >
          {m.toUpperCase()}
        </button>
      ))}
    </div>
  );
  const version = (
    <span className="version muted small" title={t('app.versionTitle')}>
      v{CLIENT_VERSION}
      {st.serverVersion && st.serverVersion !== CLIENT_VERSION && t('app.serverVersion', { version: st.serverVersion })}
    </span>
  );
  const controls = (
    <>
      <h1>Wiz-War</h1>
      <span className="muted small">{st.connected ? t('app.playingAs', { name: st.name }) : t('app.reconnecting')}</span>
      {/* specs/017-offline-play: offline play, or no network for online play (where offline play is the way on) */}
      {OFFLINE_MODE ? (
        <span className="chip offline-chip" role="status">
          {t('offline.chip')}
        </span>
      ) : (
        !st.connected &&
        !online && (
          <button className="chip offline-chip" onClick={() => switchMode(true)}>
            {t('offline.noNetwork')}
          </button>
        )
      )}
      {!(st.match && st.match.status === 'playing') && (
        <button className={`chip library-link ${library ? 'on' : ''}`} aria-pressed={library} onClick={() => openLibrary(!library)}>
          {t('app.library')}
        </button>
      )}
      <button className={`chip rules-link ${rules ? 'on' : ''}`} aria-pressed={rules} onClick={() => openRules(!rules)}>
        {t('rules.link')}
      </button>
      <SettingsButton />
      <button className="chip report-link" aria-haspopup="dialog" onClick={() => openReport()}>
        {t('report.open')}
      </button>
      {viewToggle}
      {version}
    </>
  );
  let body;
  // the game and the menu screens carry these controls themselves (the Menu panel, the main menu's gems)
  let gameScreen = false;
  // which screen is showing: a change re-keys the wrapper below, which plays the screen entrance (ui.css)
  let screen = 'menu';
  const menuNav = {
    openLibrary: () => openLibrary(true),
    openRules: () => openRules(true),
    openCredits: () => openCredits(true),
    openWorkshop: () => openWorkshop(true),
    openTutorial: (id: string) => openTutorial(id),
    footer: (
      <>
        {viewToggle}
        {version}
      </>
    ),
  };
  // during a match the rules open over the game, which keeps running underneath
  const rulesScreen = (
    <Suspense fallback={<Loading label={t('rules.opening')} />}>
      <Rules onClose={() => openRules(false)} nav={playing ? undefined : menuNav} />
    </Suspense>
  );
  const creditsScreen = (
    <Suspense fallback={<Loading label={t('app.openingCredits')} />}>
      <Credits onClose={() => openCredits(false)} />
    </Suspense>
  );
  // the Library and rules carry their own links (Rules ⇄ Library, Back): no top bar
  if (admin && !replay) {
    gameScreen = true;
    screen = 'reports';
    body = (
      <ReportsAdmin
        onReproduce={(record, step) => go(() => setReplay({ record, step }))}
        onClose={() =>
          go(() => {
            setAdmin(false);
            history.replaceState(null, '', '/');
          })
        }
      />
    );
  } else if (credits && !playing) {
    gameScreen = true;
    screen = 'credits';
    body = creditsScreen;
  } else if (rules && !playing) {
    gameScreen = true;
    screen = 'rules';
    body = rulesScreen;
  } else if (workshop && !playing) {
    gameScreen = true;
    screen = 'workshop';
    body = (
      <Suspense fallback={<Loading label={t('app.openingWorkshop')} />}>
        <Workshop onClose={() => openWorkshop(false)} />
      </Suspense>
    );
  } else if (library) {
    gameScreen = true;
    screen = 'library';
    body = (
      <Suspense fallback={<Loading label={t('app.openingLibrary')} />}>
        <Library onClose={() => openLibrary(false)} nav={menuNav} />
      </Suspense>
    );
  } else if (tutorial) {
    gameScreen = true;
    screen = 'tutorial';
    body =
      tutorialNeedsExp && !tutExpReady ? (
        <Loading label={t('app.loading')} />
      ) : (
        <TutorialGame
          key={`${tutorial}-${tutorialRun}`}
          id={tutorial}
          name={st.name || t('lobby.wizard.defaultName')}
          look={st.look ?? undefined}
          view3d={view3d}
          controls={controls}
          onLeave={() => openTutorial(null)}
          onStart={(id) => openTutorial(id)}
          onRules={() => {
            flushSync(() => setTutorial(null));
            openRules(true);
          }}
        />
      );
  } else if (replay) {
    gameScreen = true;
    screen = 'replay';
    body = <ReplayViewer source={replay} onClose={closeReplay} view3d={view3d} footer={menuNav.footer} />;
  } else if (!st.guestId) body = <div className="center muted">{st.connected ? t('app.entering') : t('app.connecting')}</div>;
  else if (st.match && st.view && st.match.status !== 'lobby') {
    gameScreen = true;
    screen = 'game';
    body =
      customMatch && cardsFor !== customMatch ? (
        <Loading label={t('app.loadingCards')} />
      ) : (
        <Game st={st} api={api} onReplay={(matchId) => go(() => setReplay({ matchId }))} view3d={view3d} controls={controls} />
      );
  } else if (st.match) {
    gameScreen = true;
    screen = 'waiting';
    body = <WaitingRoom st={st} api={api} nav={menuNav} />;
  } else {
    gameScreen = true;
    body = <Lobby st={st} api={api} onReplay={(r) => go(() => setReplay(r))} nav={menuNav} />;
  }
  const shown = rules && playing ? 'rules' : credits && playing ? 'credits' : screen;
  useEffect(() => uxEvent('wizwar.ux.screen', { 'wizwar.screen': shown }), [shown]);
  const [hang, setHang] = useState<HangKind | null>(null);
  // offline packs the browser cleared (iOS: a site unused for a week, unless installed; storage pressure)
  const [packsGone, setPacksGone] = useState(false);
  useEffect(() => {
    if (!swActive()) return;
    void import('./offline/packs').then((m) => m.missingPacks()).then((gone) => gone.length && setPacksGone(true));
  }, []);
  useEffect(() => {
    const stop = watchHangs();
    const off = onHang((kind) => {
      count('wizwar.client.hangs', 1, { 'wizwar.hang.kind': kind });
      setHang(kind);
    });
    // e2e: hangs are never offered under automation, so the toast checks show one this way (wiz-war-wsd8)
    if (navigator.webdriver) Object.assign(window, { __wizwarHang: setHang });
    return () => {
      stop();
      off();
    };
  }, []);
  where.screen = shown;
  where.matchId = st.match?.id;
  where.view3d = viewMode.mode === '3d';
  // what a report's screenshot hides (wiz-war-l49)
  where.names = () => [st.name, ...(st.view?.players.map((p) => p.name) ?? []), ...[st.match, ...st.lobby].flatMap((m) => [m?.name ?? '', ...(m?.seats.map((x) => x.name ?? '') ?? [])])];
  if (!tutorial) where.tutorial = undefined;
  return (
    <div className="app">
      {handOff && (
        <Suspense fallback={null}>
          <HandOff request={handOff} />
        </Suspense>
      )}
      {!gameScreen && <header className="topbar">{controls}</header>}
      {/* a new build on the server, or (installed app) a downloaded update waiting: offered on menus, never mid-game */}
      {(updateReason || updateWaiting) && !gameScreen && (
        <div className="update-banner" role="status">
          {t('app.newVersion')} <button onClick={reloadForUpdate}>{t('app.reload')}</button>
        </div>
      )}
      {/* the server no longer serves this client's protocol (wiz-war-czh.16), or (wiz-war-ew3u) a new build was deployed
          or a code chunk is gone: reloading fetches the new build. A new build waits for a safe point in a match */}
      <Dialog
        open={!!st.reloadRequired || (!updateLater && gameScreen && promptNow(updateReason, { inGame, myMove: myMove(st) }))}
        onClose={() => (st.reloadRequired || updateReason === 'chunk' ? reloadForUpdate() : setUpdateLater(true))}
        backdropClose={false}
        title={t('app.updatedTitle')}
        actions={
          <>
            {!st.reloadRequired && updateReason !== 'chunk' && (
              <Button size="sm" onClick={() => setUpdateLater(true)}>
                {t('app.updateLater')}
              </Button>
            )}
            <Button onClick={reloadForUpdate}>{t('app.reload')}</Button>
          </>
        }
      >
        <p>{t('app.updatedReload')}</p>
      </Dialog>
      <ToastRegion>
        {packsGone && (
          <Toast tone="warn" onDismiss={() => setPacksGone(false)}>
            {t(OFFLINE_MODE ? 'offline.packsGone.offline' : 'offline.packsGone.online')}
          </Toast>
        )}
        {slowOffer && slowOffer !== 'open' && slowOffer !== 'used' && (
          <Suspense fallback={null}>
            <SlowOffer kind={slowOffer} onDone={setSlowOffer} />
          </Suspense>
        )}
        {hang && (
          <Toast tone="warn" onDismiss={() => setHang(null)} timeout={20_000}>
            {t(hang === 'no_reply' ? 'report.hang.noReply' : 'report.hang.frozen')}{' '}
            <button
              onClick={() => {
                setHang(null);
                openReport(true);
              }}
            >
              {t('report.open')}
            </button>
          </Toast>
        )}
        {st.error && (
          <Toast tone="error" onDismiss={api.clearError}>
            {st.error} <button onClick={() => openReport(true)}>{t('report.open')}</button>
          </Toast>
        )}
      </ToastRegion>
      <Suspense fallback={<Loading label={t('app.loading')} />}>
        <Screen key={screen} name={screen}>
          {body}
        </Screen>
      </Suspense>
      {(viewHint === 'open' || slowOffer === 'open') && (
        <Suspense fallback={null}>
          <ViewHintDialog onChoose={chooseView} />
        </Suspense>
      )}
      {rules && playing && <div className="rules-overlay">{rulesScreen}</div>}
      {credits && playing && !rules && <div className="credits-overlay">{creditsScreen}</div>}
    </div>
  );
}

/** Someone waits on this player: their turn, or a decision of theirs pending (never interrupted by the update prompt). */
function myMove(st: { seat: string | null; view: GameView | null }): boolean {
  const v = st.view;
  if (!v || !st.seat) return false;
  if (v.pending.some((p) => p.playerId === st.seat)) return true;
  return v.players[v.turn.active]?.id === st.seat;
}

export type Api = ReturnType<typeof useNet>['api'];
export type St = ReturnType<typeof useNet>['st'];

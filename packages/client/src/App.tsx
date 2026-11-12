import { lazy, Suspense, useEffect, useState } from 'react';
import { useNet } from './net';
import { CLIENT_VERSION } from './version';
import { useViewMode } from './viewMode';
import { Lobby } from './Lobby';
import { WaitingRoom } from './WaitingRoom';
import { Game } from './Game';
import { ReplayViewer, type ReplaySource } from './Replay';

const Library = lazy(() => import('./Library'));
const inLibrary = () => location.pathname.startsWith('/library');

export function App() {
  const { st, api } = useNet();
  const viewMode = useViewMode();
  const [library, setLibrary] = useState(inLibrary);
  useEffect(() => {
    const onPop = () => setLibrary(inLibrary());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const openLibrary = (open: boolean) => {
    history.pushState(null, '', open ? '/library/cards' : '/');
    setLibrary(open);
  };
  const [replay, setReplay] = useState<ReplaySource | null>(() => {
    const id = new URLSearchParams(location.search).get('replay');
    return id ? { matchId: id } : null;
  });
  const closeReplay = () => {
    setReplay(null);
    if (location.search.includes('replay=')) history.replaceState(null, '', '/');
  };
  // invite links: /?join=<matchId>
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('join');
    if (st.guestId && id) {
      api.join(id);
      history.replaceState(null, '', '/');
    }
  }, [st.guestId]); // eslint-disable-line react-hooks/exhaustive-deps
  let body;
  if (library)
    body = (
      <Suspense fallback={<div className="center muted">Opening the library…</div>}>
        <Library onClose={() => openLibrary(false)} />
      </Suspense>
    );
  else if (replay) body = <ReplayViewer source={replay} onClose={closeReplay} view3d={viewMode.mode === '3d'} />;
  else if (!st.guestId) body = <div className="center muted">{st.connected ? 'Entering the labyrinth…' : 'Connecting to server…'}</div>;
  else if (st.match && st.view && st.match.status !== 'lobby') body = <Game st={st} api={api} onReplay={(matchId) => setReplay({ matchId })} view3d={viewMode.mode === '3d'} />;
  else if (st.match) body = <WaitingRoom st={st} api={api} />;
  else body = <Lobby st={st} api={api} onReplay={setReplay} />;
  return (
    <div className="app">
      <header className="topbar">
        <h1>Wiz-War</h1>
        <span className="muted small">{st.connected ? `Playing as ${st.name}` : 'Reconnecting…'}</span>
        {!(st.match && st.match.status === 'playing') && (
          <button className={`chip library-link ${library ? 'on' : ''}`} aria-pressed={library} onClick={() => openLibrary(!library)}>
            Library
          </button>
        )}
        <div className="view-toggle" role="group" aria-label="Board view">
          {(['2d', '3d'] as const).map((m) => (
            <button
              key={m}
              className={`chip ${viewMode.mode === m ? 'on' : ''}`}
              aria-pressed={viewMode.mode === m}
              disabled={m === '3d' && !viewMode.canUse3D}
              title={m === '3d' && !viewMode.canUse3D ? 'Your browser does not support WebGL, so the 3D board is unavailable.' : `Show the ${m.toUpperCase()} board`}
              onClick={() => viewMode.setMode(m)}
            >
              {m.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="version muted small" title="Client build / server version">
          v{CLIENT_VERSION}
          {st.serverVersion && st.serverVersion !== CLIENT_VERSION && ` · server ${st.serverVersion}`}
        </span>
      </header>
      {staleClient(st.servedClientVersion) && (
        <div className="update-banner" role="status">
          A new version of Wiz-War is available. <button onClick={() => location.reload()}>Reload</button>
        </div>
      )}
      {st.error && (
        <div className="toast" role="alert" onClick={api.clearError}>
          {st.error}
        </div>
      )}
      {body}
    </div>
  );
}

/** Reloading only helps when the server now serves a different client build than the one running. */
export function staleClient(served: string | null): boolean {
  return !import.meta.env.DEV && CLIENT_VERSION !== 'dev' && !!served && served !== CLIENT_VERSION;
}

export type Api = ReturnType<typeof useNet>['api'];
export type St = ReturnType<typeof useNet>['st'];

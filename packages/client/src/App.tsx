import { useEffect } from 'react';
import { useNet } from './net';
import { Lobby } from './Lobby';
import { WaitingRoom } from './WaitingRoom';
import { Game } from './Game';

export function App() {
  const { st, api } = useNet();
  // invite links: /?join=<matchId>
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('join');
    if (st.guestId && id) {
      api.join(id);
      history.replaceState(null, '', '/');
    }
  }, [st.guestId]); // eslint-disable-line react-hooks/exhaustive-deps
  let body;
  if (!st.guestId) body = <div className="center muted">{st.connected ? 'Entering the labyrinth…' : 'Connecting to server…'}</div>;
  else if (st.match && st.view && st.match.status !== 'lobby') body = <Game st={st} api={api} />;
  else if (st.match) body = <WaitingRoom st={st} api={api} />;
  else body = <Lobby st={st} api={api} />;
  return (
    <div className="app">
      <header className="topbar">
        <h1>Wiz-War</h1>
        <span className="muted small">{st.connected ? `Playing as ${st.name}` : 'Reconnecting…'}</span>
      </header>
      {st.error && (
        <div className="toast" role="alert" onClick={api.clearError}>
          {st.error}
        </div>
      )}
      {body}
    </div>
  );
}

export type Api = ReturnType<typeof useNet>['api'];
export type St = ReturnType<typeof useNet>['st'];

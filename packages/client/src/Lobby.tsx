import { lazy, Suspense, useState } from 'react';
import type { Api, St } from './App';
import type { MatchSettings } from './net';
import { isReplayRecord } from '@wizwar/engine';
import type { ReplaySource } from './Replay';
import { defaultLook } from './wizardLook';

const LookPicker = lazy(() => import('./LookPicker'));

export const SCHOOLS = ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'];

export function Lobby({ st, api, onReplay }: { st: St; api: Api; onReplay?: (src: ReplaySource) => void }) {
  const [fileError, setFileError] = useState<string | null>(null);
  const finished = st.lobby.filter((m) => m.status === 'finished');
  const openFile = async (file: File | undefined) => {
    if (!file || !onReplay) return;
    try {
      const rec = JSON.parse(await file.text());
      if (!isReplayRecord(rec)) throw new Error('That file is not a Wiz-War replay');
      setFileError(null);
      onReplay({ record: rec });
    } catch (e) {
      setFileError((e as Error).message);
    }
  };
  const [name, setName] = useState(st.name);
  const [picking, setPicking] = useState(false);
  const look = st.look ?? (st.guestId ? defaultLook(st.guestId) : null);
  const [settings, setSettings] = useState<Partial<MatchSettings>>({ name: `${st.name || 'Wizard'}'s duel`, maxPlayers: 4, side: 'A', aiFill: 'tactical' });
  const open = st.lobby.filter((m) => m.status === 'lobby');
  const playing = st.lobby.filter((m) => m.status === 'playing');

  return (
    <main className="lobby">
      <section className="panel">
        <h2>Your wizard</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            api.rename(name.trim() || 'Wizard');
          }}
        >
          <label className="grow">
            Name
            <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit">Save</button>
          <button type="button" aria-expanded={picking} disabled={!look} onClick={() => setPicking((p) => !p)}>
            Appearance
          </button>
        </form>
        {picking && look && (
          <Suspense fallback={<p className="muted small">Loading the picker…</p>}>
            <LookPicker look={look} onChange={api.setLook} onClose={() => setPicking(false)} />
          </Suspense>
        )}
      </section>

      <section className="panel">
        <h2>Create a match</h2>
        <form
          className="grid2"
          onSubmit={(e) => {
            e.preventDefault();
            api.create(settings);
          }}
        >
          <label>
            Match name
            <input value={settings.name ?? ''} maxLength={40} onChange={(e) => setSettings({ ...settings, name: e.target.value })} />
          </label>
          <label>
            Players
            <select value={settings.maxPlayers} onChange={(e) => setSettings({ ...settings, maxPlayers: Number(e.target.value) })}>
              {[2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Board side
            <select value={settings.side} onChange={(e) => setSettings({ ...settings, side: e.target.value as 'A' | 'B' })}>
              <option value="A">A – new layouts</option>
              <option value="B">B – classic layouts</option>
            </select>
          </label>
          <label>
            Fill empty seats with
            <select value={settings.aiFill ?? 'none'} onChange={(e) => setSettings({ ...settings, aiFill: e.target.value === 'none' ? null : (e.target.value as any) })}>
              <option value="casual">Casual AI</option>
              <option value="tactical">Tactical AI</option>
              <option value="competitive">Competitive AI</option>
              <option value="none">Nobody (wait for humans)</option>
            </select>
          </label>
          <div className="span2 row end">
            <button type="submit" className="primary">
              Create match
            </button>
          </div>
        </form>
      </section>

      <section className="panel span-all">
        <h2>Open matches</h2>
        {open.length === 0 && <p className="muted">No open matches. Create one and invite friends with the link, or play against the AI.</p>}
        <ul className="matchlist">
          {open.map((m) => (
            <li key={m.id}>
              <div>
                <strong>{m.name}</strong>
                <div className="muted small">
                  {m.seats.filter((s) => s.kind !== 'open').length}/{m.seats.length} seated · side {m.settings.side}
                </div>
              </div>
              <button onClick={() => api.join(m.id)}>Join</button>
            </li>
          ))}
        </ul>
        {playing.length > 0 && (
          <>
            <h3>In progress</h3>
            <ul className="matchlist">
              {playing.map((m) => (
                <li key={m.id}>
                  <div>
                    <strong>{m.name}</strong>
                    <div className="muted small">{m.seats.map((s) => s.name).join(', ')}</div>
                  </div>
                  <button onClick={() => api.join(m.id)}>{m.seats.some((s) => s.guestId === st.guestId) ? 'Rejoin' : 'Watch'}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="panel span-all">
        <h2>Replays</h2>
        {finished.length > 0 ? (
          <ul className="matchlist">
            {finished.map((m) => (
              <li key={m.id}>
                <div>
                  <strong>{m.name}</strong>
                  <div className="muted small">
                    {m.seats.map((s) => s.name).join(', ')}
                    {m.winner && ` · ${m.seats.find((s) => s.playerId === m.winner)?.name} won`}
                  </div>
                </div>
                <button onClick={() => onReplay?.({ matchId: m.id })}>Watch replay</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Finished games from the last hour appear here.</p>
        )}
        <label className="file">
          Open a downloaded replay
          <input type="file" accept="application/json,.json" onChange={(e) => openFile(e.target.files?.[0])} />
        </label>
        {fileError && <p className="small error-text">{fileError}</p>}
      </section>
    </main>
  );
}

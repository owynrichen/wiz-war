import { lazy, Suspense, useEffect, useState } from 'react';
import type { Api, St } from './App';
import { SCHOOLS } from './Lobby';
import { describeLook } from './wizardLook';

const LookPicker = lazy(() => import('./LookPicker'));

const OPTIONAL_RULES = [
  ['unclutteredMinds', 'Uncluttered Minds', 'maintained spells do not count against your hand size'],
  ['deadlyTreasures', 'Deadly Treasures', 'a wizard dies if both of their treasures are in enemy home bases'],
  ['heavyItems', 'Heavy Items', 'picking up any object ends your Move and Cast phase'],
  ['permanentCreations', 'Permanent Creations', 'created objects stay until destroyed and are not maintained'],
  ['treasureHunters', 'Treasure Hunters', 'kills score nothing; win with two enemy treasures in your home base'],
] as const;

const STYLES = [
  ['casual', 'Casual AI'],
  ['tactical', 'Tactical AI'],
  ['competitive', 'Competitive AI'],
] as const;

export function WaitingRoom({ st, api }: { st: St; api: Api }) {
  const m = st.match!;
  const host = m.hostId === st.guestId;
  const s = m.settings;
  const set = (patch: Record<string, unknown>) => api.configure(m.id, { settings: patch });
  const link = `${location.origin}/?join=${m.id}`;
  const [picked, setPicked] = useState<string[]>(s.schools ?? []);
  const [picking, setPicking] = useState(false);
  const mySeat = m.seats.findIndex((x) => x.kind === 'human' && x.guestId === st.guestId);
  useEffect(() => setPicked(s.schools ?? []), [s.schools?.join()]);

  return (
    <main className="lobby">
      <section className="panel span-all">
        <div className="row spread">
          <h2>{s.name}</h2>
          <button onClick={api.leave}>Leave</button>
        </div>
        <p className="muted small">
          Invite friends: <code className="selectable">{link}</code>
        </p>
        <h3>Seats</h3>
        <ul className="seats">
          {m.seats.map((seat, i) => (
            <li key={i} className={`seat ${seat.kind}`}>
              <span className="seatno">{i + 1}</span>
              {seat.kind === 'human' && (
                <span>
                  {seat.name} {seat.guestId === m.hostId && <em className="muted">(host)</em>} {seat.guestId === st.guestId && <em className="muted">(you)</em>}
                  {seat.look && <span className="muted small"> · {describeLook(seat.look)}</span>}
                  {seat.guestId === st.guestId && (
                    <button type="button" className="small" aria-expanded={picking} onClick={() => setPicking((p) => !p)}>
                      Change look
                    </button>
                  )}
                </span>
              )}
              {seat.kind !== 'human' && host && (
                <select aria-label={`Seat ${i + 1}`} value={seat.kind === 'ai' ? seat.style : 'open'} onChange={(e) => api.configure(m.id, { seats: [{ index: i, seat: e.target.value }] })}>
                  <option value="open">Open for a human</option>
                  {STYLES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
              {seat.kind === 'ai' && !host && <span>{seat.name} ({seat.style} AI)</span>}
              {seat.kind === 'open' && !host && <span className="muted">Open</span>}
            </li>
          ))}
        </ul>
        {picking && mySeat >= 0 && st.look && (
          <Suspense fallback={<p className="muted small">Loading the picker…</p>}>
            <LookPicker look={m.seats[mySeat].look ?? st.look} onChange={api.setLook} onClose={() => setPicking(false)} />
          </Suspense>
        )}

        <h3>Rules</h3>
        <div className="grid2">
          <label>
            Players
            <select disabled={!host} value={s.maxPlayers} onChange={(e) => set({ maxPlayers: Number(e.target.value) })}>
              {[2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Board side
            <select disabled={!host} value={s.side} onChange={(e) => set({ side: e.target.value })}>
              <option value="A">A – new layouts</option>
              <option value="B">B – classic layouts</option>
            </select>
          </label>
          <label>
            Victory points to win
            <select disabled={!host} value={s.victoryPoints} onChange={(e) => set({ victoryPoints: Number(e.target.value) })}>
              {[2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Empty seats at start
            <select disabled={!host} value={s.aiFill ?? 'none'} onChange={(e) => set({ aiFill: e.target.value === 'none' ? null : e.target.value })}>
              {STYLES.map(([v, l]) => (
                <option key={v} value={v}>
                  Fill with {l}
                </option>
              ))}
              <option value="none">Leave empty</option>
            </select>
          </label>
          <label>
            Turn time limit
            <select disabled={!host} value={s.turnSeconds} onChange={(e) => set({ turnSeconds: Number(e.target.value) })}>
              <option value={0}>No limit</option>
              {[60, 90, 120, 180, 300].map((n) => (
                <option key={n} value={n}>
                  {n / 60 >= 1 && n % 60 === 0 ? `${n / 60} min` : `${n} s`}
                </option>
              ))}
            </select>
          </label>
          <label>
            If a player disconnects or is away
            <select disabled={!host} value={s.disconnectPolicy} onChange={(e) => set({ disconnectPolicy: e.target.value })}>
              <option value="ai">AI takes over</option>
              <option value="forfeit">Wizard forfeits</option>
            </select>
          </label>
          <label>
            Reconnect window (seconds)
            <input disabled={!host} type="number" min={5} max={600} value={s.reconnectSeconds} onChange={(e) => set({ reconnectSeconds: Number(e.target.value) })} />
          </label>
        </div>
        <fieldset className="schools" disabled={!host}>
          <legend>Schools of magic (White Cantrip is always included)</legend>
          <label className="check">
            <input type="radio" checked={!s.schools} onChange={() => set({ schools: null })} /> 3 random schools
          </label>
          <label className="check">
            <input type="radio" checked={!!s.schools && s.schools.length === 3} onChange={() => set({ schools: ['Alchemy', 'Elemental', 'Mentalism'] })} /> Choose 3:
          </label>
          <label className="check" title="Optional rule: shuffle every base school into one enormous deck">
            <input type="radio" checked={!!s.schools && s.schools.length === SCHOOLS.length} onChange={() => set({ schools: SCHOOLS })} /> All schools (Giant Book of Spells)
          </label>
          {s.schools && s.schools.length === 3 &&
            SCHOOLS.map((sc) => (
              <label key={sc} className="check">
                <input
                  type="checkbox"
                  checked={picked.includes(sc)}
                  onChange={(e) => {
                    const next = e.target.checked ? [...picked, sc] : picked.filter((x) => x !== sc);
                    if (next.length > 3) return;
                    setPicked(next);
                    if (next.length === 3) set({ schools: next });
                  }}
                />{' '}
                {sc}
              </label>
            ))}
          {s.schools && s.schools.length === 3 && picked.length !== 3 && <span className="muted small">Pick exactly 3.</span>}
        </fieldset>
        <fieldset className="schools" disabled={!host}>
          <legend>Optional rules</legend>
          {OPTIONAL_RULES.map(([key, name, help]) => (
            <label key={key} className="check" title={help}>
              <input
                type="checkbox"
                checked={!!s.optionalRules?.[key]}
                onChange={(e) => set({ optionalRules: { ...s.optionalRules, [key]: e.target.checked } })}
              />{' '}
              {name}
              <span className="muted small"> — {help}</span>
            </label>
          ))}
        </fieldset>
        <div className="row end">
          {host ? (
            <button className="primary" onClick={() => api.start(m.id)}>
              Start match
            </button>
          ) : (
            <span className="muted">Waiting for the host to start…</span>
          )}
        </div>
      </section>
    </main>
  );
}

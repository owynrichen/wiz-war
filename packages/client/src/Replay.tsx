import { CARD_DEFS, isReplayRecord, replayMatch, viewFor, applyActionMut, type GameState, type ReplayRecord } from '@wizwar/engine';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Board, colorHex, colorText } from './Board';
import { Board3D, CardImg } from './Game';
import { CLIENT_VERSION } from './version';

export type ReplaySource = { matchId: string } | { record: ReplayRecord };

const SNAPSHOT_EVERY = 20;

/** Rebuilds states on demand from periodic snapshots. */
class ReplayPlayer {
  snapshots: GameState[] = [];
  total: number;
  error: string | null = null;
  constructor(readonly rec: ReplayRecord) {
    const s = replayMatch(rec, 0).state;
    this.snapshots.push(structuredClone(s));
    for (let i = 0; i < rec.actions.length; i++) {
      try {
        applyActionMut(s, rec.actions[i]);
      } catch (e) {
        this.error = `Step ${i + 1} could not be replayed (${(e as Error).message}). The replay may come from a different game version.`;
        break;
      }
      if ((i + 1) % SNAPSHOT_EVERY === 0) this.snapshots.push(structuredClone(s));
    }
    this.total = this.error ? Number(this.error.match(/Step (\d+)/)![1]) - 1 : rec.actions.length;
  }
  stateAt(step: number): GameState {
    const k = Math.min(Math.floor(step / SNAPSHOT_EVERY), this.snapshots.length - 1);
    const s = structuredClone(this.snapshots[k]);
    for (let i = k * SNAPSHOT_EVERY; i < step; i++) applyActionMut(s, this.rec.actions[i]);
    return s;
  }
}

export function ReplayViewer({ source, onClose, view3d = false }: { source: ReplaySource; onClose: () => void; view3d?: boolean }) {
  const [rec, setRec] = useState<ReplayRecord | null>('record' in source ? source.record : null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);

  useEffect(() => {
    if (!('matchId' in source)) return;
    fetch(`/api/matches/${encodeURIComponent(source.matchId)}/replay`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        if (!isReplayRecord(body)) throw new Error('Not a Wiz-War replay');
        setRec(body);
      })
      .catch((e) => setLoadError(e.message));
  }, [source]);

  const player = useMemo(() => (rec ? new ReplayPlayer(rec) : null), [rec]);
  const state = useMemo(() => (player ? player.stateAt(step) : null), [player, step]);

  useEffect(() => {
    if (!playing || !player) return;
    if (step >= player.total) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setStep((x) => Math.min(player.total, x + 1)), 1000 / speed);
    return () => clearTimeout(t);
  }, [playing, step, speed, player]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!player) return;
      if (e.key === 'ArrowRight') setStep((x) => Math.min(player.total, x + 1));
      if (e.key === 'ArrowLeft') setStep((x) => Math.max(0, x - 1));
      if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player]);

  if (loadError)
    return (
      <main className="lobby">
        <section className="panel span-all">
          <h2>Replay unavailable</h2>
          <p>{loadError}</p>
          <button onClick={onClose}>Back</button>
        </section>
      </main>
    );
  if (!rec || !player || !state) return <div className="center muted">Loading replay…</div>;

  const view = viewFor(state, null, { reveal: true });
  const active = view.players[view.turn.active];
  const last = rec.actions[step - 1];
  const lastBy = last ? view.players.find((p) => p.id === last.playerId)?.name : null;
  const winner = rec.winner ? rec.seats.find((s) => s.playerId === rec.winner)?.name : null;
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(rec)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `wizwar-replay-${rec.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="game replay">
      <section className="board-wrap">
        {view3d ? (
          <Suspense fallback={<div className="center muted">Loading 3D board…</div>}>
            <Board3D view={view} highlights={new Set()} moveSquares={new Set()} onTarget={() => {}} me={null} />
          </Suspense>
        ) : (
          <Board view={view} highlights={new Set()} moveSquares={new Set()} onTarget={() => {}} me={null} />
        )}
      </section>
      <aside className="side">
        <div className="panel">
          <div className="row spread">
            <strong>Replay: {rec.name}</strong>
            <button className="small" onClick={onClose}>
              Close
            </button>
          </div>
          <div className="small muted">
            {new Date(rec.createdAt).toLocaleString()} · {winner ? `${winner} won` : 'no winner'} · recorded on v{rec.serverVersion}
            {rec.serverVersion !== CLIENT_VERSION && ' (different from this version)'}
          </div>
          {player.error && <p className="small error-text">{player.error}</p>}
          <div className="row wrap replay-controls">
            <button onClick={() => setStep(0)} aria-label="First step">
              ⏮
            </button>
            <button onClick={() => setStep((x) => Math.max(0, x - 1))} aria-label="Previous step">
              ◀
            </button>
            <button className="primary" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? '⏸' : '▶'}
            </button>
            <button onClick={() => setStep((x) => Math.min(player.total, x + 1))} aria-label="Next step">
              ▶|
            </button>
            <button onClick={() => setStep(player.total)} aria-label="Last step">
              ⏭
            </button>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">
              {[1, 2, 4, 8].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          </div>
          <input type="range" min={0} max={player.total} value={step} onChange={(e) => setStep(Number(e.target.value))} aria-label="Replay position" />
          <div className="small">
            Step {step}/{player.total} · Turn {view.turn.number} · <span style={{ color: colorText(active?.color ?? '') }}>{active?.name}</span>
            {lastBy && ` · last: ${lastBy} ${last!.action.type}`}
          </div>
          <div className="row">
            <button className="small" onClick={download}>
              Download replay
            </button>
          </div>
        </div>
        <div className="panel players">
          {view.players.map((p) => (
            <div key={p.id} className={`player ${p.alive ? '' : 'dead'} ${p.id === active?.id ? 'active' : ''}`}>
              <span className="swatch" style={{ background: colorHex(p.color) }} />
              <div className="grow">
                <div className="row spread">
                  <strong>{p.name}</strong>
                  <span>★ {p.vp}</span>
                </div>
                <div className="small muted">
                  ♥ {Math.max(0, p.life)} {p.items.length > 0 && `· carrying ${p.items.map((c) => CARD_DEFS[view.cards[c]?.defId]?.name).join(', ')}`}
                </div>
                <div className="replay-hand">
                  {(p.hand ?? []).map((c) => (
                    <CardImg key={c} view={view} cardId={c} className="tiny usable" />
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="panel log" role="log" aria-label="Game log" tabIndex={0}>
          {view.log
            .slice(-80)
            .reverse()
            .map((e) => (
              <div key={e.seq} className={`log-${e.type}`}>
                {e.text}
              </div>
            ))}
        </div>
      </aside>
    </main>
  );
}

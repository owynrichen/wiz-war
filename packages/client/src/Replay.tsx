import { isReplayRecord, matchSchools, packUsesExpansions, replayMatch, viewFor, applyActionMut, type GameState, type ReplayRecord } from '@wizwar/engine';
import { OFFLINE_MODE } from './offline/mode';
import { Loading } from './ui';
import { patternBackground } from './teamPatterns';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ensureSchools, packSchools, schoolsLoaded } from './expansions';
import { installPackCards } from './packs/matchCards';
import { MatchRules } from './MatchRules';
import { Board, colorHex } from './Board';
import type { ReactNode } from 'react';
import './replayScreen.css';
import { focusPlayer } from './cameraBus';
import { Board3D, CardImg } from './Game';
import { CLIENT_VERSION } from './version';
import { cardName, engineText, formatDate, formatList, t } from './i18n';

const DiceRoll = lazy(() => import('./DiceRoll'));

export type ReplaySource = { matchId: string } | { record: ReplayRecord; step?: number };

const SNAPSHOT_EVERY = 20;

/** Rebuilds states on demand from periodic snapshots. */
class ReplayPlayer {
  snapshots: GameState[] = [];
  total: number;
  error: string | null = null;
  failedAt = -1;
  constructor(readonly rec: ReplayRecord) {
    // a match played with a custom pack: its cards come with the replay (specs/012-card-creator)
    installPackCards(rec.config.customCards);
    const s = replayMatch(rec, 0).state;
    this.snapshots.push(structuredClone(s));
    for (let i = 0; i < rec.actions.length; i++) {
      try {
        applyActionMut(s, rec.actions[i]);
      } catch (e) {
        this.error = t('replay.stepFailed', { n: i + 1, error: (e as Error).message });
        this.failedAt = i;
        break;
      }
      if ((i + 1) % SNAPSHOT_EVERY === 0) this.snapshots.push(structuredClone(s));
    }
    this.total = this.failedAt >= 0 ? this.failedAt : rec.actions.length;
  }
  stateAt(step: number): GameState {
    const k = Math.min(Math.floor(step / SNAPSHOT_EVERY), this.snapshots.length - 1);
    const s = structuredClone(this.snapshots[k]);
    for (let i = k * SNAPSHOT_EVERY; i < step; i++) applyActionMut(s, this.rec.actions[i]);
    return s;
  }
}

export function ReplayViewer({ source, onClose, view3d = false, footer }: { source: ReplaySource; onClose: () => void; view3d?: boolean; footer?: ReactNode }) {
  const [rec, setRec] = useState<ReplayRecord | null>('record' in source ? source.record : null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // a problem report's Reproduce opens at the reported moment (wiz-war-3e3.16)
  const [step, setStep] = useState('record' in source ? (source.step ?? 0) : 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  // the big die rolls for steps taken after the replay opened, even before its lazy code is in
  const diceSince = useRef<number | null>(null);

  useEffect(() => {
    if (!('matchId' in source)) return;
    // offline (specs/017-offline-play): the in-browser host's replays are in IndexedDB
    (OFFLINE_MODE
      ? import('./offline/replays').then(async ({ localReplay }) => {
          const rec = await localReplay(source.matchId);
          if (!rec) throw new Error(t('replay.unavailable'));
          return rec;
        })
      : fetch(`/api/matches/${encodeURIComponent(source.matchId)}/replay`).then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
          return body;
        })
    )
      .then((body) => {
        if (!isReplayRecord(body)) throw new Error(t('replay.notReplay'));
        setRec(body);
      })
      .catch((e) => setLoadError(e.message));
  }, [source]);

  // a match with expansion schools replays once those schools' code is in (wiz-war-pjh.5); a pack's expansion steps too
  const schools = useMemo(() => [...new Set([...(rec?.config.expansions?.length ? matchSchools(rec.config) : []), ...packSchools(packUsesExpansions(rec?.config.customCards?.pack))])], [rec]);
  const needExp = schools.length > 0;
  // ready when this record's code is in (decided per record: it arrives after the first render)
  const expKey = schools.join(',');
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const expReady = loadedFor === expKey || schoolsLoaded(schools);
  useEffect(() => {
    if (needExp && !expReady) void ensureSchools(schools).then(() => setLoadedFor(expKey));
  }, [needExp, expReady, expKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const player = useMemo(() => (rec && (!needExp || expReady) ? new ReplayPlayer(rec) : null), [rec, needExp, expReady]);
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
      <main className="lobby replay-unavailable">
        <section className="panel span-all">
          <h2>{t('replay.unavailable')}</h2>
          <p>{loadError}</p>
          <button onClick={onClose}>{t('common.back')}</button>
        </section>
      </main>
    );
  if (!rec || !player || !state) return <Loading label={t('replay.loading')} />;

  const view = viewFor(state, null, { reveal: true });
  diceSince.current ??= view.log.length ? view.log[view.log.length - 1].seq : -1;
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
    <main className="game replay replay-screen">
      <section className="board-wrap">
        {view3d ? (
          <Suspense fallback={<Loading label={t('common.loading3d')} />}>
            <Board3D view={view} highlights={new Set()} moveSquares={new Set()} onTarget={() => {}} me={null} />
          </Suspense>
        ) : (
          <Board view={view} highlights={new Set()} moveSquares={new Set()} onTarget={() => {}} me={null} />
        )}
        {/* each step's dice, in the time the step is shown while playing */}
        <Suspense fallback={null}>
          <DiceRoll view={view} since={diceSince.current} view3d={!!view3d} budgetMs={playing ? (1000 / speed) * 0.9 : undefined} />
        </Suspense>
      </section>
      <aside className="side">
        <div className="panel">
          <div className="row spread">
            <strong>{t('replay.title', { name: rec.name })}</strong>
            <button className="small" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
          <div className="small muted">
            {formatDate(new Date(rec.createdAt))} · {winner ? t('replay.won', { name: winner }) : t('replay.noWinner')} ·{' '}
            <span data-i18n-skip>{t('replay.recordedOn', { version: rec.serverVersion })}</span>
            {rec.serverVersion !== CLIENT_VERSION && t('replay.otherVersion')}
          </div>
          {player.error && <p className="small error-text">{player.error}</p>}
          <div className="row wrap replay-controls">
            <button onClick={() => setStep(0)} aria-label={t('replay.first')}>
              ⏮
            </button>
            <button onClick={() => setStep((x) => Math.max(0, x - 1))} aria-label={t('replay.prev')}>
              ◀
            </button>
            <button className="primary" onClick={() => setPlaying((p) => !p)} aria-label={playing ? t('replay.pause') : t('replay.play')}>
              {playing ? '⏸' : '▶'}
            </button>
            <button onClick={() => setStep((x) => Math.min(player.total, x + 1))} aria-label={t('replay.next')}>
              ▶|
            </button>
            <button onClick={() => setStep(player.total)} aria-label={t('replay.last')}>
              ⏭
            </button>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label={t('replay.speed')}>
              {[1, 2, 4, 8].map((n) => (
                <option key={n} value={n}>
                  {t('replay.speedValue', { n })}
                </option>
              ))}
            </select>
          </div>
          <input type="range" min={0} max={player.total} value={step} onChange={(e) => setStep(Number(e.target.value))} aria-label={t('replay.position')} />
          <div className="small">
            {t('replay.status', { step, total: player.total, turn: view.turn.number })}
            <span className="swatch" style={patternBackground(active?.color ?? '', colorHex(active?.color ?? ''))} />
            <strong>{active?.name}</strong>
            {lastBy && t('replay.lastAction', { name: lastBy, action: last!.action.type })}
          </div>
          <div className="row">
            <button className="small" onClick={download}>
              {t('replay.download')}
            </button>
          </div>
        </div>
        <div className="panel players">
          {view.players.map((p) => (
            <div key={p.id} className={`player ${p.alive ? '' : 'dead'} ${p.id === active?.id ? 'active' : ''}`}>
              <span className="swatch" style={patternBackground(p.color, colorHex(p.color))} />
              <div className="grow">
                <div className="row spread">
                  <strong>{p.name}</strong>
                  {view3d && (
                    <button className="chip small camera-show" onClick={() => focusPlayer(p.id)} aria-label={t('camera.showPlayer', { name: p.name })} title={t('camera.showPlayer', { name: p.name })}>
                      {t('camera.show')}
                    </button>
                  )}
                  <span>★ {p.vp}</span>
                </div>
                <div className="small muted">
                  ♥ {Math.max(0, p.life)} {p.items.length > 0 && t('game.carrying', { items: formatList(p.items.map((c) => cardName(view.cards[c]?.defId))) })}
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
        <div className="panel log" role="log" aria-label={t('game.log')} tabIndex={0}>
          {view.log
            .filter((e) => e.type !== 'die')
            .slice(-80)
            .reverse()
            .map((e) => (
              <div key={e.seq} className={`log-${e.type}`}>
                {engineText(e)}
              </div>
            ))}
        </div>
        <div className="panel">
          <MatchRules info={{ options: rec.config.options, expansions: rec.config.expansions, spellbook: !!rec.config.spellbooks, deck: rec.config.deck }} />
        </div>
        {footer && <div className="replay-footer">{footer}</div>}
      </aside>
    </main>
  );
}

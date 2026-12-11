// The board debug overlay (wiz-war-3e3.6), for developers and testers: ?debug, or Settings › Gameplay › Board debug
// overlay (shown there only while it is on). Square coordinates, sector ids, walls and doors with their state, line
// of sight from a chosen wizard, objects and effects (hexes, mists) and the AI's last move. In 2D it is drawn over
// the board (DebugLayer, inside the board's svg); in 3D the panel carries a top-down map with the same layer. Loaded
// only when it is on, so normal play never downloads it. See docs/architecture/board-debug.md.
import { canSee, type Edge, type GameState, type GameView } from '@wizwar/engine';
import { useSyncExternalStore } from 'react';
import { CELL, colorHex, targetSquare } from './Board';
import { msgText, registerMessages, t } from './i18n';
import type { SeatInfo } from './net';
import enSettings from '../../../data/locales/en.settings.json';
import './boardDebug.css';

registerMessages(enSettings);

// the wizard whose line of sight is drawn, shared by the layer and the panel
let chosen: string | null = null;
const fns = new Set<() => void>();
const choose = (id: string | null) => {
  chosen = id;
  fns.forEach((f) => f());
};
const useChosen = () =>
  useSyncExternalStore(
    (f) => (fns.add(f), () => void fns.delete(f)),
    () => chosen,
  );

/** The wizard to draw sight from: the chosen one, else your own, else the first alive. */
function fromWizard(view: GameView, me: string | null, pick: string | null) {
  const alive = view.players.filter((p) => p.alive);
  return alive.find((p) => p.id === pick) ?? alive.find((p) => p.id === me) ?? alive[0] ?? null;
}

/** An edge's debug state: what it is and how it stands. */
export function edgeState(e: Edge): string {
  if (e.destroyed) return 'destroyed';
  if (e.overlay) return e.overlay;
  if (e.kind === 'door') return e.sealed ? 'sealed' : e.heldBy ? 'held' : 'closed';
  if (e.kind === 'wall') return e.createdBy ? 'created' : e.maxCracks === null ? 'solid' : 'wall';
  return 'open';
}

/** Squares in sight of `pos`, by the game's own rule (canSee). */
export function sightFrom(view: GameView, pos: { x: number; y: number }): Set<string> {
  const s = view as unknown as GameState;
  const out = new Set<string>();
  for (const k of Object.keys(view.board.squares)) {
    const [x, y] = k.split(',').map(Number);
    if (canSee(s, pos, { x, y })) out.add(k);
  }
  return out;
}

/** The latest log line from a seat the AI plays (an AI seat or a human seat it took over). */
export function lastAiMove(view: GameView, seats: SeatInfo[] = []) {
  const ai = new Set(seats.filter((s) => s.kind === 'ai' || s.aiTakeover).map((s) => s.playerId));
  for (let i = view.log.length - 1; i >= 0; i--) {
    const e = view.log[i];
    if (e.playerId && ai.has(e.playerId)) return e;
  }
  return null;
}

const mid = (x: number, y: number) => ({ cx: (x + 0.5) * CELL, cy: (y + 0.5) * CELL });

/** The overlay in board units (CELL a square), drawn inside a board svg; it never takes clicks. */
export function DebugLayer({ view, me }: { view: GameView; me: string | null }) {
  const pick = useChosen();
  const from = fromWizard(view, me, pick);
  const sight = from ? sightFrom(view, from.pos) : new Set<string>();
  return (
    <g className="board-debug" pointerEvents="none" aria-hidden="true" data-from={from?.id}>
      {Object.keys(view.board.squares).map((k) => {
        const [x, y] = k.split(',').map(Number);
        return (
          <g key={k}>
            <rect className={sight.has(k) ? 'dbg-sight' : 'dbg-dark'} x={x * CELL} y={y * CELL} width={CELL} height={CELL} />
            <text className="dbg-coord" x={x * CELL + 3} y={y * CELL + 11}>
              {k}
            </text>
          </g>
        );
      })}
      {view.board.sectors.map((s, i) => (
        <g key={i}>
          <rect className="dbg-sector" x={s.origin.x * CELL} y={s.origin.y * CELL} width={5 * CELL} height={5 * CELL} />
          <text className="dbg-sector-id" x={(s.origin.x + 2.5) * CELL} y={(s.origin.y + 2.5) * CELL}>
            {`${i} ${s.sectorId} r${s.rotation}`}
          </text>
        </g>
      ))}
      {Object.values(view.board.edges).map((e) => {
        const [k, rest] = e.key.split(':');
        const [x, y] = rest.split(',').map(Number);
        const l = k === 'h' ? { x1: x * CELL, y1: y * CELL, x2: (x + 1) * CELL, y2: y * CELL } : { x1: x * CELL, y1: y * CELL, x2: x * CELL, y2: (y + 1) * CELL };
        const st = edgeState(e);
        return (
          <g key={e.key} data-edge={e.key} data-state={st}>
            <line className={`dbg-edge dbg-${e.kind} dbg-${st}`} {...l} />
            {(e.kind !== 'open' || e.cracks > 0) && (
              <text className="dbg-edge-label" x={(l.x1 + l.x2) / 2} y={(l.y1 + l.y2) / 2}>
                {`${e.kind === 'door' ? 'D' : e.kind === 'wall' ? 'W' : ''}${st === 'open' ? '' : ` ${st}`}${e.maxCracks !== null ? ` ${e.cracks}/${e.maxCracks}` : ''}`}
              </text>
            )}
          </g>
        );
      })}
      {view.objects.map((o, i) => {
        const { cx, cy } = mid(o.pos.x, o.pos.y);
        return (
          <text key={o.id} className="dbg-object" x={cx} y={cy + CELL * 0.3 - (i % 2) * 10}>
            {`◆ ${o.kind}`}
          </text>
        );
      })}
      {view.effects.map((e) => {
        const p = targetSquare(view, e.target);
        if (!p) return null;
        const { cx, cy } = mid(p.x, p.y);
        return (
          <text key={e.id} className="dbg-effect" x={cx} y={cy - CELL * 0.25}>
            {`✦ ${e.defId}`}
          </text>
        );
      })}
      {from && <circle className="dbg-from" {...mid(from.pos.x, from.pos.y)} r={CELL * 0.42} />}
    </g>
  );
}

/** The panel: who to draw sight from, the AI's last move, and in 3D a top-down map with the layer. */
export default function BoardDebug({ view, me, seats, view3d }: { view: GameView; me: string | null; seats?: SeatInfo[]; view3d: boolean }) {
  const pick = useChosen();
  const from = fromWizard(view, me, pick);
  const ai = lastAiMove(view, seats);
  const W = view.board.width * CELL;
  const H = view.board.height * CELL;
  return (
    <section className="board-debug-panel" aria-label={t('debug.title')}>
      <h2>{t('debug.title')}</h2>
      <div role="group" aria-label={t('debug.sightFrom')}>
        <span>{t('debug.sightFrom')}</span>{' '}
        {view.players
          .filter((p) => p.alive)
          .map((p) => (
            <button key={p.id} aria-pressed={p.id === from?.id} onClick={() => choose(p.id)}>
              {p.name}
            </button>
          ))}
      </div>
      <p className="dbg-counts">{t('debug.counts', { squares: Object.keys(view.board.squares).length, objects: view.objects.length, effects: view.effects.length })}</p>
      <p className="dbg-ai">
        {t('debug.aiLast')} <bdi>{ai ? t('debug.aiMove', { turn: ai.turn, type: ai.type, text: ai.msg ? msgText(ai.msg) : ai.text }) : t('debug.aiNone')}</bdi>
      </p>
      <p className="dbg-legend muted small">{t('debug.legend')}</p>
      {view3d && (
        <svg className="board-debug-map" viewBox={`-8 -8 ${W + 16} ${H + 16}`} role="img" aria-label={t('debug.map')}>
          <rect x={-8} y={-8} width={W + 16} height={H + 16} fill="#0b0d12" />
          {view.players
            .filter((p) => p.alive)
            .map((p) => (
              <circle key={p.id} {...mid(p.pos.x, p.pos.y)} r={CELL * 0.3} fill={colorHex(p.color)} />
            ))}
          <DebugLayer view={view} me={me} />
        </svg>
      )}
    </section>
  );
}

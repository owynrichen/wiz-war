// The big die (wiz-war-v0yq): every die the engine rolls (its `die` events, docs/architecture/dice.md) tumbles over
// the board on every screen, players, spectators and replays alike, and lands on the server's number with who
// rolled it and what for. Lazy (loaded with the game, never on the first screen). It never holds input for more
// than the tumble (under a second), a tap or Escape skips it, reduced motion shows the result at once, and a status
// region reads each result out.
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CARD_DEFS, type GameEvent, type GameView } from '@wizwar/engine';
import { cardName, formatList, hasKey, t } from './i18n';
import { getSetting } from './settings';
import { teamColour } from './teamColours';
import { warn } from './telemetry';
import { useReducedMotion } from './ui';
import './diceRoll.css';

// once preloaded, the 3D die renders straight away: a dynamic import of a loaded chunk still resolves a task later,
// which on a busy main thread (software GL on CI) outlasted the whole tumble (wiz-war-019d)
let Loaded3D: (typeof import('./DiceRoll3D'))['default'] | null = null;
const load3D = () => import('./DiceRoll3D').then((m) => ((Loaded3D = m.default), m));
const DiceRoll3D = lazy(load3D);

/** One die on screen. */
export interface DieShown {
  seq: number;
  value: number;
  by: string | null;
  for: string;
  reroll: boolean;
}

/** Longest a roll is shown for (ms): the tumble takes up to 60% of it (never more than 940 ms), then it rests (the tumble is the only part that takes taps). */
export const DIE_SHOW_MS = 1600;
/** The tumble ends as the roll sound's dice hit the table (sfx-dice `die-tumble`, 0.94 s in; tools/audio/sfx-dice.mjs). */
const TUMBLE_MAX_MS = 940;
/** Most dice shown at once (Planar Call and Prismatic Storm roll two). */
const MAX_DICE = 3;

/** The dice in a batch of new log events (exported for tests). */
export function diceIn(events: GameEvent[]): DieShown[] {
  return events
    .filter((e) => e.type === 'die' && typeof e.data?.value === 'number')
    .map((e) => ({ seq: e.seq, value: e.data!.value as number, by: e.playerId ?? null, for: String(e.data!.purpose ?? 'roll'), reroll: !!e.data!.reroll }))
    .slice(-MAX_DICE);
}

let byPurpose: Map<string, string> | null = null;
/** The card a purpose key names: a card id, or the one card whose id ends in it ('prismatic-bolt'). */
function purposeCard(key: string): string | null {
  if (CARD_DEFS[key]) return key;
  if (!byPurpose) {
    const all = new Map<string, string[]>();
    for (const id of Object.keys(CARD_DEFS)) for (let i = id.indexOf('-'); i > 0; i = id.indexOf('-', i + 1)) all.set(id.slice(i + 1), [...(all.get(id.slice(i + 1)) ?? []), id]);
    byPurpose = new Map([...all].filter(([, ids]) => ids.length === 1).map(([k, ids]) => [k, ids[0]]));
  }
  return byPurpose.get(key) ?? null;
}

/** What a roll is for, in the player's language: a rule (dice.for.*) or a card's name (exported for tests). */
export function purposeText(key: string): string {
  if (hasKey(`dice.for.${key}`)) return t(`dice.for.${key}`);
  const card = purposeCard(key);
  return card ? cardName(card) : t('dice.for.roll');
}

/** The shown number of a tumbling die before it lands: a fixed run of faces (no randomness on the client). */
export const tumbleFace = (value: number, tick: number) => ((value + tick) % 4) + 1;

export default function DiceRoll({ view, since, view3d, budgetMs = DIE_SHOW_MS }: { view: GameView; since?: number; view3d: boolean; budgetMs?: number }) {
  const reduced = useReducedMotion();
  const lastSeq = useRef(since ?? (view.log.length ? view.log[view.log.length - 1].seq : -1));
  const [dice, setDice] = useState<DieShown[]>([]);
  const [landed, setLanded] = useState(false);
  const [announce, setAnnounce] = useState('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  const budget = Math.max(300, budgetMs);
  const tumbleMs = reduced ? 0 : Math.min(TUMBLE_MAX_MS, budget * 0.6);

  // how long the landed die stays up
  const rest = useRef(0);
  const land = useCallback(
    (ms: number) => {
      clear();
      rest.current = ms;
      setLanded(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // the landed die's time on screen counts from when it is shown, not from when it was asked for: on a busy page
  // (software GL, the die's first render) the landing could otherwise render together with the removal, and the result
  // was never on screen (wiz-war-mn0m)
  useEffect(() => {
    if (!landed || !dice.length) return;
    const id = setTimeout(() => setDice([]), rest.current);
    return () => clearTimeout(id);
  }, [landed, dice]);

  useEffect(() => {
    const end = view.log.length ? view.log[view.log.length - 1].seq : -1;
    // a replay stepped back: nothing new to roll
    if (end < lastSeq.current) {
      lastSeq.current = end;
      clear();
      setDice([]);
      return;
    }
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = end;
    const add = diceIn(fresh);
    if (!add.length) return;
    clear();
    setDice(add);
    setAnnounce(formatList(add.map((d) => t('dice.rolled', { name: view.players.find((p) => p.id === d.by)?.name ?? '', n: d.value, purpose: purposeText(d.for), reroll: d.reroll ? 'yes' : 'no' }))));
    if (!tumbleMs) {
      land(budget);
      return;
    }
    setLanded(false);
    timers.current.push(setTimeout(() => land(budget - tumbleMs), tumbleMs));
  }, [view, tumbleMs, budget, land]);

  useEffect(() => () => clear(), []);
  // the 3D die is ready before the first roll, so the roll doesn't show the painted stand-in
  useEffect(() => {
    if (view3d) void load3D();
  }, [view3d]);

  const skip = useCallback(() => land(Math.min(600, budget - tumbleMs)), [land, budget, tumbleMs]);
  useEffect(() => {
    if (!dice.length || landed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dice, landed, skip]);

  const roller = dice.length ? view.players.find((p) => p.id === dice[0].by) : undefined;
  const colour = roller ? teamColour(roller.color, getSetting('accessibility.teamColours')) : 'var(--ui-gold)';
  const purposes = [...new Set(dice.map((d) => purposeText(d.for)))];
  const purpose = formatList(purposes);
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" data-testid="dice-announce">
        {announce}
      </div>
      {dice.length > 0 && (
        <div
          className={`dice-roll ${landed ? 'landed' : 'tumbling'}${reduced ? ' still' : ''}`}
          style={{ '--die-team': colour, '--die-tumble': `${tumbleMs}ms` } as CSSProperties}
          data-testid="dice-roll"
          data-values={dice.map((d) => d.value).join(',')}
          aria-hidden="true"
        >
          {/* during the tumble a tap anywhere skips it; once landed, input goes straight through */}
          {!landed && <button type="button" className="dice-skip" tabIndex={-1} aria-label={t('dice.skip')} onClick={skip} />}
          <div className="dice-card">
            <div className="dice-row">
              {dice.map((d, i) => (
                <Die key={d.seq} view3d={view3d} value={d.value} landed={landed} tumbleMs={tumbleMs} index={i} colour={colour} />
              ))}
            </div>
            <div className="dice-caption">
              {landed ? (
                <>
                  <strong className="dice-result" data-testid="dice-result">
                    {formatList(dice.map((d) => String(d.value)))}
                  </strong>
                  <span>{t('dice.rolledFor', { name: roller?.name ?? '', purpose })}</span>
                </>
              ) : (
                <span>{t('dice.rolling', { name: roller?.name ?? '', purpose })}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** One die: the 3D model in the 3D view (the painted die while it loads), the painted die in 2D. */
function Die({ view3d, colour, ...die }: { view3d: boolean; value: number; landed: boolean; tumbleMs: number; index: number; colour: string }) {
  if (!view3d) return <PaintedDie {...die} />;
  return (
    <DieBoundary fallback={<PaintedDie {...die} />}>
      <Suspense fallback={<PaintedDie {...die} />}>{Loaded3D ? <Loaded3D {...die} colour={colour} /> : <DiceRoll3D {...die} colour={colour} />}</Suspense>
    </DieBoundary>
  );
}

/** The 3D die's own canvas can fail to start (no WebGL context to spare beside the board's, seen under software GL on
 * CI): the painted die takes its place. Without this the error reached the game screen's boundary, which took the
 * die away mid-tumble, before it landed (wiz-war-mn0m). */
class DieBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    warn('wizwar.client.die.fallback', '3D die failed; using the painted die', { 'exception.message': error.message });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** The 2D die: a painted ivory d4, face on, its number in the middle; it spins through faces and lands. */
function PaintedDie({ value, landed, tumbleMs, index }: { value: number; landed: boolean; tumbleMs: number; index: number }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (landed || !tumbleMs) return;
    const h = setInterval(() => setTick((n) => n + 1), 90);
    return () => clearInterval(h);
  }, [landed, tumbleMs]);
  const n = landed || !tumbleMs ? value : tumbleFace(value + index, tick);
  return (
    <svg className="painted-die" viewBox="0 0 120 112" style={{ '--die-i': index } as CSSProperties} data-face={n}>
      <defs>
        <linearGradient id={`die-ivory-${index}`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="var(--ui-on-gem)" />
          <stop offset="0.6" stopColor="var(--ui-parchment)" />
          <stop offset="1" stopColor="var(--ui-parchment-2)" />
        </linearGradient>
        <radialGradient id={`die-shade-${index}`} cx="0.5" cy="0.35" r="0.7">
          <stop offset="0" stopColor="var(--ui-on-gem)" stopOpacity="0.45" />
          <stop offset="1" stopColor="var(--ui-on-gem)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="60" cy="106" rx="42" ry="5" className="die-shadow" />
      <path d="M60 6 L112 96 Q114 100 109 100 L11 100 Q6 100 8 96 Z" fill={`url(#die-ivory-${index})`} className="die-body" />
      <path d="M60 6 L60 70 L112 96" className="die-edge" />
      <path d="M60 70 L8 96" className="die-edge" />
      <path d="M60 10 L104 92 L16 92 Z" fill={`url(#die-shade-${index})`} />
      <text x="60" y="66" textAnchor="middle" className="die-number">
        {n}
      </text>
    </svg>
  );
}

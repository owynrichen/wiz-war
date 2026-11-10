import { artFor, CARD_DEFS, step, type Action, type Dir, type GameView, type LegalAction } from '@wizwar/engine';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { Api, St } from './App';
import { Board, colorHex, colorText, targetId, type BoardTarget } from './Board';
import { Countdown, useSecondsLeft } from './Countdown';
import { durationShort, effectTooltip, expiringSoon, recentlyEnded } from './spells';

// 3D board (spike, wiz-war-7cc.1): loaded only when requested with ?view=3d
const Board3D = lazy(() => import('./Board3D'));
const use3D = typeof location !== 'undefined' && new URLSearchParams(location.search).get('view') === '3d';

function defOf(view: GameView, cardId: string) {
  const inst = view.cards[cardId];
  return inst ? CARD_DEFS[inst.defId] : undefined;
}

export function CardImg({ view, cardId, className, onClick, title }: { view: GameView; cardId: string; className?: string; onClick?: () => void; title?: string }) {
  const def = defOf(view, cardId);
  if (!def) return <div className={`card back ${className ?? ''}`} />;
  return (
    <button type="button" className={`card ${className ?? ''}`} onClick={onClick} title={title ?? `${def.name} — ${def.text}`}>
      <img src={encodeURI(`/${artFor('card', def.id)?.image ?? def.images[0]}`)} alt={def.name} loading="lazy" />
      <span className="card-name">{def.name}</span>
    </button>
  );
}

function sameEnergy(a: string[] | undefined, b: string[] | undefined) {
  return (a ?? []).join(',') === (b ?? []).join(',');
}

function actionCard(a: LegalAction): string | undefined {
  return a.cardId;
}

export function Game({ st, api, onReplay }: { st: St; api: Api; onReplay?: (matchId: string) => void }) {
  const view = st.view!;
  const me = st.seat;
  const mine = view.players.find((p) => p.id === me) ?? null;
  const actions = st.actions;
  const [selected, setSelected] = useState<string | null>(null);
  const [energy, setEnergy] = useState<string | null>(null);
  const [astralMode, setAstralMode] = useState(false);
  const [menu, setMenu] = useState<LegalAction[] | null>(null);
  const [discardSel, setDiscardSel] = useState<string[]>([]);

  // reset selection whenever the state changes
  useEffect(() => {
    setMenu(null);
    if (selected && !actions.some((a) => a.cardId === selected)) setSelected(null);
    setDiscardSel((d) => d.filter((c) => mine?.hand?.includes(c)));
  }, [st.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = view.pending[0];
  const myDecision = pending && pending.playerId === me;
  // choices whose options are all board squares are made by clicking the board
  const squareChoice = myDecision && pending.kind === 'choice' && pending.options.length > 0 && pending.options.every((o) => /^\d+,\d+$/.test(o.id)) ? pending : null;
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked([]), [st.version]);
  const active = view.players[view.turn.active];
  const myTurn = active?.id === me && !pending && view.stack.length === 0;

  // actions relevant to the current selection
  const candidates = useMemo(() => {
    if (myDecision) return [];
    if (selected) {
      return actions.filter((a) => actionCard(a) === selected && (a.kind === 'cast' || a.kind === 'use' || a.kind === 'item'));
    }
    return actions.filter((a) => a.kind === 'punch' || a.kind === 'pickup');
  }, [actions, selected, myDecision]);

  const isAstral = (a: LegalAction) => !!(a.action as any).modifiers?.some((m: any) => m.pos);
  const hasAstral = candidates.some(isAstral);
  const hasDirect = candidates.some((a) => !isAstral(a));
  const useAstral = hasAstral && (astralMode || !hasDirect);
  const originFiltered = candidates.filter((a) => isAstral(a) === useAstral);

  const energyKeys = useMemo(() => {
    const keys = new Map<string, string>();
    for (const a of originFiltered) {
      const ids = (a.action as any).energyCardIds as string[] | undefined;
      const k = (ids ?? []).join(',');
      if (!keys.has(k)) keys.set(k, ids && ids.length ? ids.map((c) => defOf(view, c)?.name ?? '?').join(' + ') : 'No boost');
    }
    return keys;
  }, [originFiltered, view]);
  const energyKey = energy !== null && energyKeys.has(energy) ? energy : '';
  const filtered = originFiltered.filter((a) => sameEnergy((a.action as any).energyCardIds, energyKey ? energyKey.split(',') : []) || !('energyCardIds' in a.action));

  const highlights = useMemo(() => {
    const h = new Set<string>();
    if (squareChoice) {
      for (const o of squareChoice.options) if (!picked.includes(o.id)) h.add(`sq:${o.id}`);
      return h;
    }
    for (const a of filtered) {
      const t = (a.action as any).target;
      if (t) {
        const id = targetId(t);
        if (id) h.add(id);
      }
      if (a.action.type === 'pickUp') {
        const act = a.action;
        if (act.treasureId) h.add(`tr:${act.treasureId}`);
        if (act.objectId) h.add(`ob:${act.objectId}`);
      }
    }
    return h;
  }, [filtered, squareChoice, picked]);

  const moveSquares = useMemo(() => {
    const m = new Map<string, Dir>();
    if (selected || !myTurn || !mine) return m;
    for (const a of actions) {
      if (a.action.type !== 'move') continue;
      const s = step(view.board, mine.pos, a.action.dir);
      if (s) m.set(`${s.to.x},${s.to.y}`, a.action.dir);
    }
    return m;
  }, [actions, selected, myTurn, mine, view.board]);

  const run = (a: Action) => {
    api.act(a);
    setMenu(null);
    if (a.type === 'cast' || a.type === 'useItem') setSelected(null);
  };

  const onTarget = (t: BoardTarget) => {
    if (squareChoice) {
      if (t.kind !== 'square') return;
      const id = `${t.pos.x},${t.pos.y}`;
      if (!squareChoice.options.some((o) => o.id === id)) return;
      const pick = squareChoice.pick ?? 1;
      if (pick === 1) return run({ type: 'choose', optionIds: [id] });
      setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < pick ? [...p, id] : p));
      return;
    }
    if (t.kind === 'square' && !selected) {
      const dir = moveSquares.get(`${t.pos.x},${t.pos.y}`);
      if (dir) return run({ type: 'move', dir });
    }
    const id = targetId(t);
    let matches = filtered.filter((a) => {
      const tt = (a.action as any).target;
      if (tt && targetId(tt) === id) return true;
      if (a.action.type === 'pickUp') return (t.kind === 'treasure' && a.action.treasureId === t.treasureId) || (t.kind === 'object' && a.action.objectId === t.objectId);
      return false;
    });
    // clicking a wizard's square also counts as targeting the square / wizard there
    if (!matches.length && t.kind === 'square') {
      const wz = view.players.filter((p) => p.alive && p.pos.x === t.pos.x && p.pos.y === t.pos.y).map((p) => `wz:${p.id}`);
      matches = filtered.filter((a) => {
        const tt = (a.action as any).target;
        return tt && wz.includes(targetId(tt) ?? '');
      });
    }
    if (matches.length === 1) run(matches[0].action);
    else if (matches.length > 1) setMenu(matches);
  };

  // keyboard movement
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const dirs: Record<string, Dir> = { ArrowUp: 'N', ArrowRight: 'E', ArrowDown: 'S', ArrowLeft: 'W', w: 'N', d: 'E', s: 'S', a: 'W' };
      const d = dirs[e.key];
      if (d && actions.some((a) => a.action.type === 'move' && a.action.dir === d)) {
        e.preventDefault();
        api.act({ type: 'move', dir: d });
      }
      if (e.key === 'Escape') {
        setSelected(null);
        setMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, api]);

  const winner = view.winner ? view.players.find((p) => p.id === view.winner) : null;
  const seatInfo = (pid: string) => st.match?.seats.find((s) => s.playerId === pid);
  const phaseText =
    view.turn.phase === 'moveCast' ? 'Move & Cast' : view.turn.phase === 'discardDraw' ? 'Discard & Draw' : view.turn.phase === 'over' ? 'Game over' : 'Time passes';

  const nonTargeted = filtered.filter((a) => {
    const t = (a.action as any).target;
    return !t || !targetId(t);
  });

  return (
    <main className="game">
      <section className="board-wrap">
        {use3D ? (
          <Suspense fallback={<div className="center muted">Loading 3D board…</div>}>
            <Board3D view={view} highlights={highlights} moveSquares={squareChoice ? new Set(picked) : new Set(moveSquares.keys())} onTarget={onTarget} me={me} />
          </Suspense>
        ) : (
          <Board view={view} highlights={highlights} moveSquares={squareChoice ? new Set(picked) : new Set(moveSquares.keys())} onTarget={onTarget} me={me} />
        )}
        {squareChoice && (
          <div className="menu panel square-choice" role="dialog" aria-labelledby="square-choice-title">
            <strong id="square-choice-title">{squareChoice.prompt}</strong>
            <Countdown deadline={st.timer?.playerId === me ? st.timer.deadline : null} label="Time to choose" />
            <p className="small muted">
              Click highlighted squares on the board{(squareChoice.pick ?? 1) > 1 ? ` (${picked.length}/${squareChoice.pick} chosen)` : ''}.
            </p>
            {picked.length > 0 && <p className="small">Chosen: {picked.join(' · ')}</p>}
            {(squareChoice.pick ?? 1) > 1 && (
              <div className="row end">
                <button onClick={() => setPicked([])} disabled={!picked.length}>
                  Clear
                </button>
                <button
                  className="primary"
                  disabled={picked.length < (squareChoice.min ?? squareChoice.pick ?? 1)}
                  onClick={() => run({ type: 'choose', optionIds: picked })}
                >
                  Confirm
                </button>
              </div>
            )}
          </div>
        )}
        {menu && (
          <div className="menu panel" role="menu">
            <div className="row spread">
              <strong>Choose</strong>
              <button onClick={() => setMenu(null)} aria-label="Close">
                ✕
              </button>
            </div>
            {menu.map((a, i) => (
              <button key={i} className="menu-item" onClick={() => run(a.action)}>
                {a.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <aside className="side">
        <div className="panel turn">
          <div className="row spread">
            <span>
              Turn {view.turn.number} · <strong style={{ color: colorText(active?.color ?? '') }}>{active?.name}</strong> · {phaseText}{' '}
              {st.timer?.kind === 'turn' && <Countdown deadline={st.timer.deadline} label={st.timer.playerId === me ? 'Your turn ends in' : 'Turn time left'} />}
            </span>
            <button className="small" onClick={() => confirm('Leave this match? You will forfeit if the game is in progress.') && api.leave()}>
              Leave
            </button>
          </div>
          {myTurn && view.turn.phase === 'moveCast' && (
            <div className="muted small">
              Movement left: <strong>{view.turn.movement}</strong> · Attacks: {view.turn.attacks}
              {view.turn.stunned && ' · Stunned: move or attack, not both'}
              <br />
              Click a highlighted square or use arrow keys to move. Select a card to cast it.
            </div>
          )}
          {!myTurn && !myDecision && !winner && (
            <div className="muted small">
              {pending ? `Waiting for ${view.players.find((p) => p.id === pending.playerId)?.name}…` : `Waiting for ${active?.name}…`}{' '}
              {st.timer?.kind === 'response' && <Countdown deadline={st.timer.deadline} label="Time to respond" />}
            </div>
          )}
          {me && (expiringSoon(view, me).length > 0 || recentlyEnded(view, me).length > 0) && !winner && (
            <div className="spell-notes small">
              {expiringSoon(view, me).length > 0 && (
                <div title="One duration token is removed at the start of your turn; spells with none left end.">
                  ⌛ Ends at the start of your next turn: {expiringSoon(view, me).map((e) => defOf(view, e.cardId)?.name).join(', ')}
                </div>
              )}
              {recentlyEnded(view, me).map((x) => (
                <div key={x.seq} className="muted">
                  ✓ {x.text}
                </div>
              ))}
            </div>
          )}
          {myTurn && view.turn.phase === 'moveCast' && (
            <div className="row wrap">
              {actions
                .filter((a) => a.kind === 'endPhase')
                .map((a, i) => (
                  <button key={i} className="primary" onClick={() => run(a.action)}>
                    End Move & Cast
                  </button>
                ))}
              {actions
                .filter((a) => a.kind === 'pickup' || a.kind === 'drop' || a.kind === 'punch' || a.kind === 'door')
                .map((a, i) => (
                  <button key={`p${i}`} onClick={() => run(a.action)}>
                    {a.label}
                  </button>
                ))}
            </div>
          )}
          {myTurn && view.turn.phase === 'discardDraw' && mine?.hand && (
            <div className="discard-draw">
              {!view.turn.flags.discarded && (
                <p className="small">
                  Click cards in your hand to mark them for discard, then draw.{' '}
                  {discardSel.length > 0 && (
                    <button onClick={() => (api.act({ type: 'discard', cardIds: discardSel }), setDiscardSel([]))}>Discard {discardSel.length}</button>
                  )}
                </p>
              )}
              <div className="row wrap">
                {actions
                  .filter((a) => a.kind === 'draw')
                  .map((a, i) => (
                    <button key={i} className={i === 0 ? 'primary' : ''} onClick={() => run(a.action)}>
                      {a.label}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {selected && (
          <div className="panel">
            <div className="row spread">
              <strong>{defOf(view, selected)?.name}</strong>
              <button className="small" onClick={() => setSelected(null)}>
                Cancel
              </button>
            </div>
            <p className="small card-text">{defOf(view, selected)?.text}</p>
            {hasAstral && hasDirect && (
              <div className="row wrap">
                <button className={`chip ${!useAstral ? 'on' : ''}`} onClick={() => setAstralMode(false)}>
                  Cast from here
                </button>
                <button className={`chip ${useAstral ? 'on' : ''}`} onClick={() => setAstralMode(true)} title="Discard Astral Projection to cast from an empty square within 3">
                  Astral Projection
                </button>
              </div>
            )}
            {energyKeys.size > 1 && (
              <div className="row wrap">
                {[...energyKeys.entries()].map(([k, label]) => (
                  <button key={k} className={`chip ${k === energyKey ? 'on' : ''}`} onClick={() => setEnergy(k)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {filtered.length === 0 && <p className="muted small">This card can’t be used right now.</p>}
            {filtered.length > 0 && highlights.size > 0 && <p className="muted small">Click a highlighted target on the board.</p>}
            <div className="options" role="group" aria-label="Options for this card" tabIndex={0}>
              {(highlights.size > 0 ? nonTargeted : filtered).map((a, i) => (
                <button key={i} className="menu-item" onClick={() => run(a.action)}>
                  {a.label}
                </button>
              ))}
              {highlights.size > 0 && filtered.length - nonTargeted.length > 0 && (
                <details>
                  <summary className="small muted">All {filtered.length - nonTargeted.length} targeted options</summary>
                  {filtered
                    .filter((a) => !nonTargeted.includes(a))
                    .map((a, i) => (
                      <button key={i} className="menu-item" onClick={() => run(a.action)}>
                        {a.label}
                      </button>
                    ))}
                </details>
              )}
            </div>
            {myTurn &&
              actions
                .filter((a) => a.kind === 'boost' && a.cardId === selected)
                .map((a, i) => (
                  <button key={i} onClick={() => run(a.action)}>
                    {a.label}
                  </button>
                ))}
          </div>
        )}

        <div className="panel players">
          {view.players.map((p) => {
            const seat = seatInfo(p.id);
            return (
              <div key={p.id} className={`player ${p.alive ? '' : 'dead'} ${p.id === active?.id ? 'active' : ''}`}>
                <span className="swatch" style={{ background: colorHex(p.color) }} />
                <div className="grow">
                  <div className="row spread">
                    <strong>
                      {p.name}
                      {p.id === me && ' (you)'}
                    </strong>
                    <span title="Victory points">★ {p.vp}</span>
                  </div>
                  <div className="small muted">
                    ♥ {Math.max(0, p.life)} · 🂠 {p.handSize}/{p.handLimit} · speed {p.baseSpeed}
                    {p.stun > 0 && ` · stunned ${p.stun}`}
                    {p.treasure && ' · carrying treasure'}
                    {seat?.kind === 'ai' && ` · ${seat.style} AI`}
                    {seat?.kind === 'human' && !seat.connected && ' · disconnected'}
                    {seat?.aiTakeover && ' (AI controlling)'}
                  </div>
                  {(p.items.length > 0 || view.effects.some((e) => e.casterId === p.id || (e.target.kind === 'wizard' && e.target.playerId === p.id))) && (
                    <div className="small inplay">
                      {p.items.map((c) => (
                        <span key={c} className="tag item" title={defOf(view, c)?.text}>
                          {defOf(view, c)?.name}
                        </span>
                      ))}
                      {view.effects
                        .filter((e) => e.casterId === p.id)
                        .map((e) => (
                          <span key={e.id} className={`tag spell ${e.tokens === 1 ? 'expiring' : ''}`} title={effectTooltip(view, e, me)}>
                            {defOf(view, e.cardId)?.name} · {durationShort(e)}
                          </span>
                        ))}
                      {view.effects
                        .filter((e) => e.casterId !== p.id && e.target.kind === 'wizard' && e.target.playerId === p.id)
                        .map((e) => (
                          <span key={e.id} className="tag affected" title={effectTooltip(view, e, me)}>
                            ⚠ {defOf(view, e.cardId)?.name} (by {view.players.find((x) => x.id === e.casterId)?.name}) · {durationShort(e)}
                          </span>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div className="small muted">
            Deck {view.deckSize} · Discard {view.discard.length} · Schools: {view.schools.join(', ')}
          </div>
        </div>

        <Log view={view} />
      </aside>

      <footer className="hand-row">
        <div className="hand">
          {mine?.hand?.map((c) => {
            const usable = actions.some((a) => a.cardId === c && (a.kind === 'cast' || a.kind === 'item' || a.kind === 'boost'));
            const marked = discardSel.includes(c);
            const inDiscard = myTurn && view.turn.phase === 'discardDraw' && !view.turn.flags.discarded;
            return (
              <CardImg
                key={c}
                view={view}
                cardId={c}
                className={`${selected === c ? 'selected' : ''} ${usable ? 'usable' : ''} ${marked ? 'marked' : ''}`}
                onClick={() => {
                  if (inDiscard) setDiscardSel((d) => (d.includes(c) ? d.filter((x) => x !== c) : [...d, c]));
                  else if (usable) {
                    setSelected(selected === c ? null : c);
                    setEnergy(null);
                    setAstralMode(false);
                  }
                }}
              />
            );
          })}
        </div>
        {mine && (mine.items.length > 0 || view.effects.some((e) => e.casterId === me)) && (
          <div className="inplay-cards">
            {mine.items.map((c) => (
              <CardImg
                key={c}
                view={view}
                cardId={c}
                className={`small ${selected === c ? 'selected' : ''} ${actions.some((a) => a.cardId === c && a.kind === 'use') ? 'usable' : ''}`}
                onClick={() => actions.some((a) => a.cardId === c && a.kind === 'use') && setSelected(selected === c ? null : c)}
              />
            ))}
            {view.effects
              .filter((e) => e.casterId === me)
              .map((e) => (
                <div key={e.id} className="effect-card">
                  <CardImg
                    view={view}
                    cardId={e.cardId}
                    className={`small ${actions.some((a) => a.cardId === e.cardId && a.kind === 'use') ? 'usable' : ''}`}
                    onClick={() => actions.some((a) => a.cardId === e.cardId && a.kind === 'use') && setSelected(e.cardId)}
                  />
                  <span className={`tokens ${e.tokens === null ? 'perm' : ''} ${e.tokens === 1 ? 'expiring' : ''}`} title={effectTooltip(view, e, me)}>
                    {e.tokens === null ? '∞' : e.tokens}
                  </span>
                  {actions.some((a) => a.action.type === 'endEffect' && a.action.effectId === e.id) && (
                    <button className="small end-effect" onClick={() => run({ type: 'endEffect', effectId: e.id })}>
                      End
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}
      </footer>

      {myDecision && !squareChoice && <Prompt view={view} actions={actions} api={api} deadline={st.timer?.playerId === me ? st.timer.deadline : null} version={st.version} />}

      {winner && (
        <div className="overlay">
          <div className="panel endgame" role="dialog" aria-modal="true" aria-labelledby="endgame-title">
            <h2 id="endgame-title" style={{ color: colorText(winner.color) }}>{winner.id === me ? 'Victory!' : `${winner.name} wins!`}</h2>
            <p>
              {view.players
                .map((p) => `${p.name}: ${p.vp} VP${p.alive ? '' : ' (slain)'}`)
                .join(' · ')}
            </p>
            <div className="row end wrap">
              {st.match && onReplay && <button onClick={() => onReplay(st.match!.id)}>Watch replay</button>}
              {st.match && (
                <a className="button" href={`/api/matches/${st.match.id}/replay`} download>
                  Download replay
                </a>
              )}
              <button className="primary" onClick={api.leave}>
                Back to lobby
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

/** Move keyboard focus into a dialog when it opens. */
function focusFirst(el: HTMLDivElement | null) {
  if (el && !el.contains(document.activeElement)) el.querySelector<HTMLElement>('button, [tabindex]')?.focus();
}

function Log({ view }: { view: GameView }) {
  const entries = view.log.slice(-120).reverse();
  return (
    <div className="panel log" role="log" aria-live="polite" aria-label="Game log" tabIndex={0}>
      {entries.map((e) => {
        const p = e.playerId ? view.players.find((x) => x.id === e.playerId) : null;
        return (
          <div key={e.seq} className={`log-${e.type}`}>
            {p && <span className="dot" style={{ background: colorHex(p.color) }} />}
            {e.text}
          </div>
        );
      })}
    </div>
  );
}

function Prompt({ view, actions, api, deadline, version }: { view: GameView; actions: LegalAction[]; api: Api; deadline: number | null; version: number }) {
  const d = view.pending[0];
  const me = view.players.find((p) => p.id === d.playerId)!;
  const [sel, setSel] = useState<string[]>([]);
  const left = useSecondsLeft(deadline);
  useEffect(() => {
    setSel([]);
  }, [version]);

  if (d.kind === 'respond') {
    const frame = view.stack.find((f) => f.id === d.frameId);
    const caster = frame ? view.players.find((p) => p.id === frame.casterId) : null;
    const what = frame ? (frame.kind === 'punch' ? 'a punch' : frame.kind === 'pickup' ? 'picking up a treasure' : CARD_DEFS[frame.defId]?.name) : 'something';
    const target = frame?.target.kind === 'wizard' ? view.players.find((p) => p.id === (frame.target as any).playerId)?.name : null;
    return (
      <div className="overlay">
        <div className="panel prompt" role="dialog" aria-modal="true" aria-labelledby="prompt-title" ref={focusFirst}>
          <h3 id="prompt-title">Respond?</h3>
          <p>
            <strong>{caster?.name}</strong> — {what}
            {target ? ` targeting ${target}` : ''}.
          </p>
          {frame?.cardId && CARD_DEFS[frame.defId] && <p className="small card-text">{CARD_DEFS[frame.defId].text}</p>}
          <div className="options" role="group" aria-label="Counter spells you can cast" tabIndex={0}>
            {actions
              .filter((a) => a.kind === 'counter')
              .map((a, i) => (
                <button key={i} className="menu-item" onClick={() => api.act(a.action)}>
                  {a.label}
                </button>
              ))}
          </div>
          <div className="row end">
            <button className="primary" onClick={() => api.act({ type: 'respond', cardId: null })}>
              Pass{left !== null ? ` (${left}s)` : ''}
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (d.kind === 'discardToLimit') {
    return (
      <div className="overlay">
        <div className="panel prompt wide" role="dialog" aria-modal="true" aria-labelledby="prompt-title" ref={focusFirst}>
          <h3 id="prompt-title">
            Discard {d.count} card(s) <Countdown deadline={deadline} label="Time to choose" />
          </h3>
          <p className="small muted">You are over your hand limit.</p>
          <div className="hand">
            {me.hand?.map((c) => (
              <CardImg key={c} view={view} cardId={c} className={sel.includes(c) ? 'marked' : 'usable'} onClick={() => setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : s.length < d.count ? [...s, c] : s))} />
            ))}
          </div>
          <div className="row end">
            <button className="primary" disabled={sel.length !== d.count} onClick={() => api.act({ type: 'discard', cardIds: sel })}>
              Discard {sel.length}/{d.count}
            </button>
          </div>
        </div>
      </div>
    );
  }
  // choice
  const pick = d.pick ?? 1;
  const min = d.min ?? pick;
  return (
    <div className="overlay">
      <div className="panel prompt wide" role="dialog" aria-modal="true" aria-labelledby="prompt-title" ref={focusFirst}>
        <h3 id="prompt-title">
          {d.prompt} <Countdown deadline={deadline} label="Time to choose" />
        </h3>
        <div className="options" role="group" aria-label="Choices" tabIndex={0}>
          {d.options.map((o) =>
            view.cards[o.id] ? (
              <CardImg key={o.id} view={view} cardId={o.id} className={sel.includes(o.id) ? 'marked' : 'usable'} onClick={() => (pick === 1 ? api.act({ type: 'choose', optionIds: [o.id] }) : setSel((s) => (s.includes(o.id) ? s.filter((x) => x !== o.id) : s.length < pick ? [...s, o.id] : s)))} />
            ) : (
              <button key={o.id} className={`menu-item ${sel.includes(o.id) ? 'on' : ''}`} onClick={() => (pick === 1 ? api.act({ type: 'choose', optionIds: [o.id] }) : setSel((s) => (s.includes(o.id) ? s.filter((x) => x !== o.id) : s.length < pick ? [...s, o.id] : s)))}>
                {o.label}
              </button>
            ),
          )}
        </div>
        {pick > 1 && (
          <div className="row end">
            <button className="primary" disabled={sel.length < min} onClick={() => api.act({ type: 'choose', optionIds: sel })}>
              Confirm ({sel.length}/{pick})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

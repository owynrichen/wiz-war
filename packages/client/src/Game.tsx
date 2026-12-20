import { CardFace, drawnCards } from './CardFace';
import { OFFLINE_MODE } from './offline/mode';
import { patternBackground, patternImage, usePatternsOn } from './teamPatterns';
import { CARD_DEFS, step, type Action, type Dir, type GameView, type LegalAction, type Msg } from '@wizwar/engine';
import { artFor, artUrl } from './gameArt';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { Api, St } from './App';
import { Board, colorHex } from './Board';
import { useGameInteraction } from './useGameInteraction';
import { cueForAction, type CueLayer } from './dirCues';
import { cardDrag, useCardDrag } from './cardDrag';
import { Countdown, useSecondsLeft } from './Countdown';
import { durationShort, effectTooltip, expiringSoon, recentlyEnded } from './spells';
import { cardName, cardRulesText, engineText, formatList, msgText, t } from './i18n';
import { energyOptions, filterByEnergy, groupCounters } from './interaction';
import { navigate, sectionForPhase } from './rulesData';
import { MatchRules } from './MatchRules';

import { CameraSlot, focusPlayer } from './cameraBus';
import { CardInspect } from './CardInspect';
import { Board2DView } from './Board2DView';
import { Loading, Button, Dialog, FloatingPanel, FloatingPanelGroup, Panel, PortraitStrip, TurnBanner } from './ui';
import { useFlip } from './ui/flip';
import { useSetting } from './settings';
import './gameStage.css';
import { useAmbienceBeds, useGameSounds, useLastingLoops, useTimerWarning } from './sfx';
import { useMatchMusic } from './music';
import { CATCH_UP_STEP_MS, useCatchUp } from './catchUp';

// 3D board: a separate chunk, loaded only when the 3D view is chosen
export const Board3D = lazy(() => import('./Board3D'));
// the board debug overlay (?debug, wiz-war-3e3.6): its own chunk, loaded only when it is on
const BoardDebug = lazy(() => import('./BoardDebug'));
const DiceRoll = lazy(() => import('./DiceRoll'));
const DebugLayer = lazy(() => import('./BoardDebug').then((m) => ({ default: m.DebugLayer })));

/**
 * A large, readable copy of a hand card (wiz-war-3e3.13): shown above the card while it's hovered or focused, and
 * for the selected card; drawn over everything (the board included) and never in the way of clicks.
 */
function CardZoom({ view, cardId, box }: { view: GameView; cardId: string; box: DOMRect }) {
  const def = defOf(view, cardId);
  if (!def) return null;
  // as large as fits above the card: up to 340 px wide, the card's 670:1052 proportions
  const w = Math.max(200, Math.min(340, ((box.top - 16) * 670) / 1052, window.innerWidth - 16));
  const h = (w * 1052) / 670;
  const left = Math.min(Math.max(8, box.left + box.width / 2 - w / 2), window.innerWidth - w - 8);
  const top = Math.max(8, box.top - h - 8);
  return (
    <div className="card-zoom" style={{ left, top, width: w }} aria-hidden="true">
      {drawnCards() ? <CardFace defId={def.id} width={w} /> : <img src={artUrl(artFor('card', def.id)?.image ?? def.images[0], artFor('card', def.id))} alt="" width={w} />}
    </div>
  );
}

// The hovered or focused hand card (with its box), kept outside the Game component: hovering or focusing a card used
// to re-render the whole game screen (the board included), 30 to 45 ms on every focus before a click (wiz-war-5d9).
type Zoom = { cardId: string; box: DOMRect } | null;
let zoomNow: Zoom = null;
const zoomSubs = new Set<() => void>();
function setZoom(f: (z: Zoom) => Zoom) {
  const next = f(zoomNow);
  if (next === zoomNow) return;
  zoomNow = next;
  zoomSubs.forEach((cb) => cb());
}
const zoomOn = (cardId: string) => (box: DOMRect | null) => setZoom((z) => (box ? { cardId, box } : z?.cardId === cardId ? null : z));
const subscribeZoom = (cb: () => void) => (zoomSubs.add(cb), () => void zoomSubs.delete(cb));

/** The zoomed copy of the hovered card, subscribed on its own so only it renders on hover. */
function HoverZoom({ view, hidden }: { view: GameView; hidden: boolean }) {
  const zoom = useSyncExternalStore(subscribeZoom, () => zoomNow);
  return zoom && !hidden ? <CardZoom view={view} cardId={zoom.cardId} box={zoom.box} /> : null;
}

function defOf(view: GameView, cardId: string) {
  const inst = view.cards[cardId];
  const def = inst ? CARD_DEFS[inst.defId] : undefined;
  // the card's name and rules text in the player's language
  return def && { ...def, name: cardName(def.id), text: cardRulesText(def.id) };
}

/** A pile's on-screen box (an element marked data-pile), or a card-sized box just off the hand's end edge. */
function pileRect(pile: 'deck' | 'discard', hand: HTMLElement | null): DOMRect | null {
  const el = document.querySelector(`[data-pile="${pile}"]`);
  if (el) return el.getBoundingClientRect();
  const card = hand?.querySelector('[data-flip-key]')?.getBoundingClientRect();
  if (!hand || !card) return null;
  const h = hand.getBoundingClientRect();
  const rtl = getComputedStyle(hand).direction === 'rtl';
  const x = pile === 'deck' ? (rtl ? h.left - card.width : h.right) : rtl ? h.right : h.left - card.width;
  return new DOMRect(x, h.top + card.height * 0.4, card.width, card.height);
}

export function CardImg({
  view,
  cardId,
  className,
  onClick,
  title,
  onPointerDown,
  style,
  onHover,
  inert,
  flipKey,
}: {
  view: GameView;
  cardId: string;
  className?: string;
  onClick?: (e?: React.MouseEvent<HTMLElement>) => void;
  title?: string;
  onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  style?: React.CSSProperties;
  /** hovered (with the card's on-screen box) or left (null): the game shows a large readable copy */
  onHover?: (box: DOMRect | null) => void;
  /** a picture inside another control (no button of its own: controls must not nest) */
  inert?: boolean;
  /** animates across layout changes in a useFlip container (ui/motion.ts) */
  flipKey?: string;
}) {
  const def = defOf(view, cardId);
  // face down: the painted card back (drawn cards), else the plain back
  if (!def) return <div className={`card back ${drawnCards() ? 'painted' : ''} ${className ?? ''}`} />;
  const face = drawnCards() ? (
    <CardFace defId={def.id} width={170} />
  ) : (
    <img src={artUrl(artFor('card', def.id)?.image ?? def.images[0], artFor('card', def.id))} alt={inert ? '' : def.name} loading="lazy" draggable={false} />
  );
  if (inert)
    return (
      <span className={`card ${className ?? ''}`} style={style} aria-hidden="true">
        {face}
      </span>
    );
  return (
    <button
      type="button"
      className={`card ${className ?? ''}`}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerEnter={onHover && ((e) => e.pointerType === 'mouse' && onHover(e.currentTarget.getBoundingClientRect()))}
      onPointerLeave={onHover && (() => onHover(null))}
      onFocus={onHover && ((e) => onHover(e.currentTarget.getBoundingClientRect()))}
      onBlur={onHover && (() => onHover(null))}
      style={style}
      data-def={def.id}
      data-flip-key={flipKey}
      title={title ?? `${def.name} — ${def.text}`}
    >
      {face}
      <span className="card-name">{def.name}</span>
    </button>
  );
}

export function Game({
  st,
  api,
  onReplay,
  view3d = false,
  controls,
  tutorial = false,
}: {
  st: St;
  api: Api;
  onReplay?: (matchId: string) => void;
  view3d?: boolean;
  /** the app's menu (rules, settings, board view), shown in the game's Menu panel */
  controls?: ReactNode;
  /** a tutorial (TutorialGame.tsx): its guide sits over the reserved slot, and it shows its own ending */
  tutorial?: boolean;
}) {
  const use3D = view3d;
  // a late or returning player first watches the moves they missed (wiz-war-19o)
  const catchUpMatch = st.match?.id;
  const onCaughtUp = useCallback(() => catchUpMatch && api.caughtUp?.(catchUpMatch), [api, catchUpMatch]);
  const cu = useCatchUp(st.catchUp, onCaughtUp);
  const view = cu.view ?? st.view!;
  const me = st.seat;
  const actions = cu.active ? [] : st.actions;
  const ix = useGameInteraction({ view, me, actions, version: st.version, act: api.act });
  // Settings → Gameplay hints; the team colours re-render the board when changed (Accessibility)
  const [hints] = useSetting('gameplay.hints');
  // offline: sharing a finished game's result for the statistics, if the player allows analytics (specs/017-offline-play)
  const [shareOk] = useSetting('privacy.analytics');
  const [shared, setShared] = useState<boolean | null>(null);
  const [debugBoard] = useSetting('gameplay.debugBoard');
  useSetting('accessibility.teamColours');
  usePatternsOn();
  useGameSounds(view, me);
  // the big die starts from what's on the board now (it loads lazily, after the first view)
  const [diceSince] = useState(() => (view.log.length ? view.log[view.log.length - 1].seq : -1));
  useLastingLoops(view);
  useAmbienceBeds(view, me, use3D);
  useMatchMusic(view, me, st.match?.id ?? '');
  // tell the server once this table is up (and again after a reconnect) so the clocks only start then
  const [tableUp, setTableUp] = useState(!use3D);
  const onTableUp = useCallback(() => setTableUp(true), []);
  const matchId = st.match?.id;
  useEffect(() => {
    // (a tutorial runs in the browser: its scripted wizards wait for this too, wiz-war-19o)
    if ((tableUp || !use3D) && st.connected && (matchId || tutorial)) api.ready?.(matchId ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableUp, use3D, st.connected, matchId]);
  useTimerWarning(useSecondsLeft(st.timer?.playerId === me ? st.timer.deadline : null));
  // the large readable copy of a hovered or focused hand card (or of the selected one)
  // a new game screen starts with no zoomed card
  useEffect(() => () => setZoom(() => null), []);
  // the 3D camera controls render into the Camera panel (Camera3D portals them here)
  const [camSlot, setCamSlot] = useState<HTMLElement | null>(null);
  // the turn panel starts as one line in the top bar; its details unfold under it (wiz-war-n7h)
  const [promptOpen, setPromptOpen] = useState(false);
  // the selected card's action chosen and waiting for a target on the board; a card looked at but not playable now
  const [targeting, setTargeting] = useState(false);
  const [peek, setPeek] = useState<string | null>(null);
  const {
    mine,
    pending,
    myDecision,
    myTurn,
    active,
    squareChoice,
    dirChoice,
    cues,
    selected,
    setSelected,
    energyKeys,
    energyKey,
    setEnergy,
    menu,
    setMenu,
    discardSel,
    setDiscardSel,
    picked,
    setPicked,
    highlights,
    onTarget,
    run,
    filtered,
    nonTargeted,
  } = ix;
  // a modal prompt (respond, discard, confirm) owns the screen: no hand card's zoom over it, and none left behind after
  // (wiz-war-a5q)
  const modalOpen = (!!myDecision && !squareChoice && !dirChoice) || !!ix.confirming;
  useEffect(() => {
    if (modalOpen) setZoom(() => null);
  }, [modalOpen]);
  const { hasAstral, hasDirect, useAstral, setMode: setAstralMode } = ix.astral;
  // direction choices drawn on the board (wiz-war-3e3.15)
  const cueActive = ix.cueHover ?? ix.cueFocus;
  const cueLayer: CueLayer = { cues, active: cueActive, label: (c) => engineText(c.text), hover: ix.setCueHover, pick: (c) => run(c.action) };
  const previewCue = (a: Action) => {
    const c = cueForAction(cues, a);
    return c ? { onMouseEnter: () => ix.setCueHover(c.key), onMouseLeave: () => ix.setCueHover(null), onFocus: () => ix.setCueHover(c.key), onBlur: () => ix.setCueHover(null) } : {};
  };
  const focusedCue = cues.find((c) => c.key === ix.cueFocus);
  const drag = useCardDrag(ix.selectCard);
  useEffect(() => setTargeting(false), [selected]);
  // card motion (ui/motion.ts useFlip): drawn cards fan in from the deck, played ones fly to their play area or up
  // onto the board, discarded ones to the discard pile; the rest glide to their new places in the fan
  const handRef = useRef<HTMLDivElement>(null);
  // the action bar's height, kept free under the hand on phones (it wraps to more rows in long languages, wiz-war-89z)
  const barObs = useRef<ResizeObserver>(undefined);
  const actionBar = useCallback((el: HTMLDivElement | null) => {
    barObs.current?.disconnect();
    if (!el) return;
    // and the turn prompt's bottom edge, which the board sits under on short phones (wiz-war-6rm)
    const stage = el.parentElement;
    const prompt = stage?.querySelector<HTMLElement>('.game-prompt');
    // set next frame: setting it in the callback re-lays out the board and loops the observer. One pending frame at
    // a time, and only a changed value is written: a window being resized fires this on every event, and each write
    // re-laid out the board (and resized the 3D canvas) again (wiz-war-fzqp)
    let queued = 0;
    const set = (name: string, v: string) => stage && stage.style.getPropertyValue(name) !== v && stage.style.setProperty(name, v);
    barObs.current = new ResizeObserver(() => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        set('--action-bar-h', el.offsetHeight + 'px');
        if (stage && prompt) set('--prompt-bottom', Math.round(prompt.getBoundingClientRect().bottom - stage.getBoundingClientRect().top) + 'px');
      });
    });
    barObs.current.observe(el);
    if (prompt) barObs.current.observe(prompt);
  }, []);
  const lastSelected = useRef<string | null>(null);
  if (selected) lastSelected.current = selected;
  useFlip(handRef, [mine?.hand?.join(','), mine?.items.join(',')], {
    enterFrom: () => pileRect('deck', handRef.current),
    exitTo: (id) => {
      const inPlay = document.querySelector(`.inplay-cards [data-flip-key="${CSS.escape(id)}"]`);
      if (inPlay) return { rect: inPlay.getBoundingClientRect() };
      if (lastSelected.current === id) return { rect: null, lift: true };
      return { rect: pileRect('discard', handRef.current) };
    },
  });
  useEffect(() => {
    if (!peek) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPeek(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [peek]);

  const winner = view.winner ? view.players.find((p) => p.id === view.winner) : null;
  // the match's optional rules (wiz-war-wu30): tutorials have none worth listing
  const ms = tutorial ? undefined : st.match?.settings;
  const seatInfo = (pid: string) => st.match?.seats.find((s) => s.playerId === pid);
  const phaseText = t(
    view.turn.phase === 'moveCast' ? 'game.phase.moveCast' : view.turn.phase === 'discardDraw' ? 'game.phase.discardDraw' : view.turn.phase === 'over' ? 'game.phase.over' : 'game.phase.timePasses',
  );

  return (
    <main className={`game stage ${use3D ? 'view3d' : ''}`} style={{ '--n-wizards': view.players.length } as CSSProperties}>
      <TurnBanner cue={myTurn && !winner ? String(view.turn.number) : null} text={t('game.turnBanner')} />
      {cu.active ? (
        <div className="catch-up panel">
          <span className="sr-only" role="status">
            {t('game.catchUp.start', { n: cu.total })}
          </span>
          <span aria-hidden="true">{t('game.catchUp.progress', { n: cu.step, total: cu.total })}</span>
          <Button size="sm" onClick={onCaughtUp}>
            {t('game.catchUp.skip')}
          </Button>
        </div>
      ) : (
        st.missed && (
          <div className="catch-up panel" role="status">
            <span>{t('game.catchUp.summary', { n: st.missed.count })}</span>
            <Button size="sm" onClick={() => api.clearMissed?.()}>
              {t('game.catchUp.dismiss')}
            </Button>
          </div>
        )
      )}
      <CameraSlot.Provider value={use3D ? camSlot : null}>
        <section className="board-wrap">
          {use3D ? (
            <Suspense fallback={<Loading variant="overlay" label={t('common.loading3d')} />}>
              <Board3D view={view} highlights={highlights} moveSquares={ix.markedSquares} onTarget={onTarget} me={me} cues={cueLayer} onReady={onTableUp} />
            </Suspense>
          ) : (
            <Board2DView view={view} me={me} myTurn={myTurn} highlights={highlights} controlsSlot={camSlot}>
              {(viewBox) => (
                <Board
                  view={view}
                  highlights={highlights}
                  moveSquares={ix.markedSquares}
                  onTarget={onTarget}
                  me={me}
                  viewBox={viewBox}
                  cues={cueLayer}
                  overlay={
                    debugBoard && (
                      <Suspense fallback={null}>
                        <DebugLayer view={view} me={me} />
                      </Suspense>
                    )
                  }
                />
              )}
            </Board2DView>
          )}
        </section>
      </CameraSlot.Provider>
      <Suspense fallback={null}>
        <DiceRoll view={view} since={diceSince} view3d={use3D} budgetMs={cu.active ? CATCH_UP_STEP_MS * 0.8 : undefined} />
      </Suspense>
      {debugBoard && (
        <Suspense fallback={null}>
          <BoardDebug view={view} me={me} seats={st.match?.seats} view3d={use3D} />
        </Suspense>
      )}

      <div className="hud">
        {/* the board's own choices (several actions on one square, squares to pick): over the board, under nothing */}
        {squareChoice && (
          <div className="menu panel square-choice" role="dialog" aria-labelledby="square-choice-title">
            <strong id="square-choice-title">{engineText({ prompt: squareChoice.prompt, msg: squareChoice.promptMsg })}</strong>
            <Countdown deadline={st.timer?.playerId === me ? st.timer.deadline : null} label={t('game.timeToChoose')} />
            <p className="small muted">{(squareChoice.pick ?? 1) > 1 ? t('game.clickSquaresN', { n: picked.length, pick: squareChoice.pick }) : t('game.clickSquares')}</p>
            {picked.length > 0 && <p className="small">{t('game.chosen', { list: picked.join(' · ') })}</p>}
            {(squareChoice.pick ?? 1) > 1 && (
              <div className="row end">
                <button onClick={() => setPicked([])} disabled={!picked.length}>
                  {t('common.clear')}
                </button>
                <button className="primary" disabled={picked.length < (squareChoice.min ?? squareChoice.pick ?? 1)} onClick={() => run({ type: 'choose', optionIds: picked })}>
                  {t('common.confirm')}
                </button>
              </div>
            )}
          </div>
        )}
        {/* a choice of direction: the paths are drawn on the board; the same choices as buttons for any input */}
        {dirChoice && (
          <div className="menu panel square-choice dir-choice" role="dialog" aria-labelledby="dir-choice-title">
            <strong id="dir-choice-title">{engineText({ prompt: dirChoice.prompt, msg: dirChoice.promptMsg })}</strong>
            <Countdown deadline={st.timer?.playerId === me ? st.timer.deadline : null} label={t('game.timeToChoose')} />
            {hints && <p className="small muted">{t('cues.hint')}</p>}
            {cues.map((c) => (
              <button key={c.key} className={`menu-item ${c.key === cueActive ? 'on' : ''}`} onClick={() => run(c.action)} {...previewCue(c.action)}>
                {engineText(c.text)}
              </button>
            ))}
          </div>
        )}
        {cues.length > 0 && (
          <div className="sr-only" role="status" aria-live="polite" data-testid="cue-announce">
            {focusedCue
              ? engineText(focusedCue.text)
              : t('cues.available', {
                  n: cues.length,
                  list: formatList(
                    cues.map((c) => engineText(c.text)),
                    'disjunction',
                  ),
                })}
          </div>
        )}
        {ix.dests && (
          <div className="menu panel square-choice dest-choice" role="dialog" aria-labelledby="dest-choice-title" data-testid="dest-choice">
            <strong id="dest-choice-title">{t('game.dest.title')}</strong>
            <p className="small muted">{t('game.dest.hint')}</p>
            <p className="sr-only" role="status" aria-live="polite">
              {ix.destPicked ? t('game.dest.picked', { label: engineText(ix.destPicked.action) }) : t('game.dest.none', { n: ix.dests.length })}
            </p>
            {ix.destPicked && <p className="small">{engineText(ix.destPicked.action)}</p>}
            <details className="dest-more">
              <summary className="small">{t('game.dest.list', { n: ix.dests.length })}</summary>
              <div className="dest-list" role="listbox" aria-labelledby="dest-choice-title">
                {ix.dests.map((d) => (
                  <button
                    key={d.key}
                    role="option"
                    aria-selected={d.key === ix.destPicked?.key}
                    className={`menu-item ${d.key === ix.destPicked?.key ? 'on' : ''}`}
                    data-dest={d.key}
                    onClick={() => ix.setDest(d.key)}
                  >
                    {engineText(d.action)}
                  </button>
                ))}
              </div>
            </details>
            <div className="row end">
              <button onClick={ix.cancelDests}>{t('common.cancel')}</button>
              <button className="primary" disabled={!ix.destPicked} onClick={() => ix.destPicked && run(ix.destPicked.action.action)}>
                {t('common.confirm')}
              </button>
            </div>
          </div>
        )}
        {menu && (
          <div className="menu panel" role="menu">
            <div className="row spread">
              <strong>{t('game.choose')}</strong>
              <button onClick={() => setMenu(null)} aria-label={t('common.close')}>
                ✕
              </button>
            </div>
            {menu.map((a, i) => (
              <button key={i} className="menu-item" onClick={() => run(a.action)} {...previewCue(a.action)}>
                {engineText(a)}
              </button>
            ))}
          </div>
        )}
        <Panel glass corners={false} className="game-prompt" data-folded={promptOpen ? undefined : ''}>
          <div className="side">
            <div className="panel turn">
              <div className="row spread">
                <span>
                  {t('game.turnLine', { n: view.turn.number })}
                  <span className="swatch" style={patternBackground(active?.color ?? '', colorHex(active?.color ?? ''))} />
                  <strong>{active?.name}</strong> · {phaseText}{' '}
                  <a
                    className="rules-help"
                    href={`/rules/${sectionForPhase(view.turn.phase)}`}
                    title={t('rules.phaseHelp')}
                    aria-label={t('rules.phaseHelp')}
                    onClick={(e) => (e.preventDefault(), navigate(`/rules/${sectionForPhase(view.turn.phase)}`))}
                  >
                    ?
                  </a>{' '}
                  {st.loading && <span className="muted">{t('game.waitingForLoad')}</span>}
                  {st.timer?.kind === 'turn' && <Countdown deadline={st.timer.deadline} label={st.timer.playerId === me ? t('game.yourTurnEnds') : t('game.turnTimeLeft')} />}
                </span>
                <span className="row">
                  <button className="small" onClick={() => confirm(t(tutorial ? 'tutorial.leaveConfirm' : 'game.leaveConfirm')) && api.leave()}>
                    {t('game.leave')}
                  </button>
                  <button
                    className="small game-prompt-fold"
                    aria-expanded={promptOpen}
                    aria-label={t(promptOpen ? 'game.panel.fold' : 'game.panel.unfold')}
                    title={t(promptOpen ? 'game.panel.fold' : 'game.panel.unfold')}
                    onClick={() => setPromptOpen((o) => !o)}
                  >
                    <span aria-hidden="true">{promptOpen ? '▴' : '▾'}</span>
                  </button>
                </span>
              </div>
              <div className="game-prompt-more" hidden={!promptOpen}>
                {myTurn && view.turn.phase === 'moveCast' && (
                  <div className="muted small">
                    {t('game.movement')}
                    <strong>{Math.max(0, view.turn.movement)}</strong>
                    {t('game.attacks', { n: view.turn.attacks })}
                    {view.turn.stunned && t('game.stunnedHint')}
                    <br />
                    {t('game.moveHint')}
                  </div>
                )}
                {!myTurn && !myDecision && !winner && (
                  <div className="muted small">
                    {t('game.waitingFor', { name: pending ? view.players.find((p) => p.id === pending.playerId)?.name : active?.name })}{' '}
                    {st.timer?.kind === 'response' && <Countdown deadline={st.timer.deadline} label={t('game.timeToRespond')} />}
                  </div>
                )}
                {me && (expiringSoon(view, me).length > 0 || recentlyEnded(view, me).length > 0) && !winner && (
                  <div className="spell-notes small">
                    {expiringSoon(view, me).length > 0 && (
                      <div title={t('game.durationHelp')}>{t('game.endsNextTurn', { list: formatList(expiringSoon(view, me).map((e) => defOf(view, e.cardId)?.name ?? '')) })}</div>
                    )}
                    {recentlyEnded(view, me).map((x) => (
                      <div key={x.seq} className="muted">
                        ✓ {x.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* what can be done now stays out of the fold (wiz-war-n7h) */}
              {myTurn && view.turn.phase === 'moveCast' && (
                <div className="row wrap">
                  {actions
                    .filter((a) => a.kind === 'pickup' || a.kind === 'drop' || a.kind === 'punch' || a.kind === 'door' || a.kind === 'endActivation' || a.kind === 'creatureTreasure')
                    .map((a, i) => (
                      <button
                        key={`p${i}`}
                        data-tutorial={a.kind === 'pickup' ? 'pickUp' : a.kind === 'drop' && !(a.action.type === 'drop' && a.action.treasure) ? 'dropItem' : a.kind}
                        onClick={() => run(a.action)}
                      >
                        {engineText(a)}
                      </button>
                    ))}
                </div>
              )}
              {myTurn && view.turn.phase === 'discardDraw' && mine?.hand && (
                <div className="discard-hint">
                  {!view.turn.flags.discarded && (
                    <p className="small">
                      {view.options?.refillHand ? t('game.refillHint') : hints && t('game.discardHint')}{' '}
                      {discardSel.length > 0 && <button onClick={() => (api.act({ type: 'discard', cardIds: discardSel }), setDiscardSel([]))}>{t('game.discardN', { n: discardSel.length })}</button>}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* targeting: the selected card as a compact chip, the board shows the legal targets */}
            {selected && targeting && (
              <div className="panel selected-card target-chip">
                <div className="row spread">
                  <strong>{t('cardActions.targeting', { card: defOf(view, selected)?.name ?? '' })}</strong>
                  <button className="small" onClick={() => setSelected(null)}>
                    {t('common.cancel')}
                  </button>
                </div>
                <div className="options" role="group" aria-label={t('game.cardOptions')}>
                  {nonTargeted.map((a, i) => (
                    <button key={i} className="menu-item" onClick={() => run(a.action)} {...previewCue(a.action)}>
                      {engineText(a)}
                    </button>
                  ))}
                  {filtered.length - nonTargeted.length > 0 && (
                    <details>
                      <summary className="small muted">{t('game.allTargeted', { n: filtered.length - nonTargeted.length })}</summary>
                      {filtered
                        .filter((a) => !nonTargeted.includes(a))
                        .map((a, i) => (
                          <button key={i} className="menu-item" onClick={() => run(a.action)}>
                            {engineText(a)}
                          </button>
                        ))}
                    </details>
                  )}
                </div>
              </div>
            )}
          </div>
        </Panel>

        <FloatingPanelGroup storageKey="game">
          <div className="game-portraits">
            <PortraitStrip
              label={t('game.panel.wizards')}
              size="sm"
              wizards={view.players.map((p) => ({
                id: p.id,
                name: p.name,
                life: Math.max(0, p.life),
                colour: colorHex(p.color),
                pattern: patternImage(p.color, colorHex(p.color)),
                active: p.id === active?.id,
                out: !p.alive,
              }))}
              onSelect={use3D ? focusPlayer : undefined}
            />
          </div>
          <FloatingPanel id="wizards" title={t('game.panel.wizards')} edge="end" top="var(--stage-wizards-top)" width="380px">
            <div className="panel players">
              {view.players.map((p) => {
                const seat = seatInfo(p.id);
                return (
                  <div key={p.id} className={`player ${p.alive ? '' : 'dead'} ${p.id === active?.id ? 'active' : ''}`}>
                    <span className="swatch" style={patternBackground(p.color, colorHex(p.color))} />
                    <div className="grow">
                      <div className="row spread">
                        <strong>
                          {p.name}
                          {p.id === me && t('game.you')}
                        </strong>
                        <span title={t('game.vp')}>★ {p.vp}</span>
                      </div>
                      <div className="small muted">
                        {t('game.stats', { life: Math.max(0, p.life), hand: p.handSize, limit: p.handLimit, speed: p.baseSpeed })}
                        {p.stun > 0 && t('game.stunned', { n: p.stun })}
                        {p.treasure && t('game.carryingTreasure')}
                        {seat?.kind === 'ai' && t('game.aiStyle', { style: t(`ai.${seat.style}`) })}
                        {seat?.kind === 'human' && !seat.connected && t('game.disconnected')}
                        {seat?.aiTakeover && t('game.aiControlling')}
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
                                {t('game.affectedBy', { card: defOf(view, e.cardId)?.name, name: view.players.find((x) => x.id === e.casterId)?.name, duration: durationShort(e) })}
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div className="small muted">{t('game.deckLine', { deck: view.deckSize, discard: view.discard.length, schools: formatList(view.schools.map((sc) => t(`school.${sc}`))) })}</div>
            </div>
          </FloatingPanel>
          <FloatingPanel id="camera" title={t('camera.label')} edge="end" top="var(--stage-camera-top)" width="420px">
            <div className="camera-slot" ref={setCamSlot} />
          </FloatingPanel>
          <FloatingPanel id="chronicle" title={t('game.panel.chronicle')} edge="end" top="var(--stage-chronicle-top)" width="380px">
            <Log view={view} unseenFrom={st.missed?.from} highlightFrom={st.highlightFrom} />
          </FloatingPanel>
          {(controls || ms) && (
            <FloatingPanel id="menu" title={t('game.panel.menu')} edge="end" top="var(--stage-menu-top)" width="360px">
              {controls && <div className="game-menu">{controls}</div>}
              {ms && <MatchRules info={{ options: ms.optionalRules, expansions: ms.expansions, spellbook: !!ms.spellbook, deck: ms.deck }} />}
            </FloatingPanel>
          )}
        </FloatingPanelGroup>

        {/* Settings → Gameplay confirmations (wiz-war-3e3.2): ending Move and Cast with moves or plays left, casting */}
        <Dialog
          open={!!ix.confirming}
          onClose={() => ix.setConfirming(null)}
          title={t(ix.confirming?.reason === 'cast' ? 'confirm.castTitle' : 'confirm.endTitle')}
          actions={
            <>
              <Button size="sm" onClick={() => ix.setConfirming(null)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" className="primary confirm-ok" autoFocus onClick={() => ix.confirming && run(ix.confirming.action, true)}>
                {t(ix.confirming?.reason === 'cast' ? 'confirm.cast' : 'confirm.end')}
              </Button>
            </>
          }
        >
          <p>
            {ix.confirming?.reason === 'cast'
              ? t('confirm.castBody', { card: ix.confirming.action.type === 'cast' ? (view.cards[ix.confirming.action.cardId] ? cardName(view.cards[ix.confirming.action.cardId].defId) : '') : '' })
              : t('confirm.endBody')}
          </p>
        </Dialog>
        {/* where the tutorial guide's overlay sits (TutorialGame.tsx places it over this, above the prompts) */}
        <div className="tutorial-slot" />
      </div>

      <HoverZoom view={view} hidden={!!selected || !!peek || modalOpen} />
      {selected && !targeting && (
        <CardInspect defId={view.cards[selected]?.defId ?? ''} onCancel={() => setSelected(null)}>
          {hasAstral && hasDirect && (
            <div className="row wrap">
              <button className={`chip ${!useAstral ? 'on' : ''}`} aria-pressed={!useAstral} onClick={() => setAstralMode(false)}>
                {t('game.castHere')}
              </button>
              <button className={`chip ${useAstral ? 'on' : ''}`} aria-pressed={useAstral} onClick={() => setAstralMode(true)} title={t('game.astralHelp')}>
                {t('game.astral')}
              </button>
            </div>
          )}
          {energyKeys.size > 1 && (
            <div className="row wrap" role="group" aria-label={t('prompt.counterEnergy')}>
              {[...energyKeys.entries()].map(([k, label]) => (
                <button key={k} className={`chip ${k === energyKey ? 'on' : ''}`} aria-pressed={k === energyKey} onClick={() => setEnergy(k)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {filtered.length === 0 && <p className="small">{t('game.cantUse')}</p>}
          {highlights.size > 0 && filtered.length > nonTargeted.length && (
            <Button data-primary className="card-action card-target" onClick={() => setTargeting(true)}>
              {t('cardActions.target')}
            </Button>
          )}
          {(highlights.size > 0 ? nonTargeted : filtered).map((a, i) => (
            <Button
              key={i}
              size={highlights.size === 0 && i === 0 ? 'md' : 'sm'}
              data-primary={highlights.size === 0 && i === 0 ? '' : undefined}
              className="card-action"
              onClick={() => run(a.action)}
              {...previewCue(a.action)}
            >
              {engineText(a)}
            </Button>
          ))}
          {myTurn &&
            actions
              .filter((a) => a.kind === 'boost' && a.cardId === selected)
              .map((a, i) => (
                <Button key={`b${i}`} size="sm" className="card-action" onClick={() => run(a.action)}>
                  {engineText(a)}
                </Button>
              ))}
        </CardInspect>
      )}
      {peek && !selected && view.cards[peek] && (
        <CardInspect defId={view.cards[peek].defId} reason={myTurn || myDecision ? t('cardActions.cantNow') : t('cardActions.notYourTurn')} onCancel={() => setPeek(null)} />
      )}
      {drag.ghost && <img className="drag-ghost" src={drag.ghost.img} alt="" style={{ left: drag.ghost.x, top: drag.ghost.y }} />}
      <footer className={`hand-row ${ix.dests ? 'tucked' : ''}`}>
        <div ref={handRef} className={`hand fan ${use3D ? 'hand3d' : ''}`} style={{ '--n-cards': mine?.hand?.length ?? 0 } as CSSProperties}>
          {mine?.hand?.map((c, i, all) => {
            const usable = actions.some((a) => a.cardId === c && (a.kind === 'cast' || a.kind === 'item' || a.kind === 'boost'));
            const marked = discardSel.includes(c);
            const inDiscard = myTurn && view.turn.phase === 'discardDraw' && !view.turn.flags.discarded;
            return (
              <CardImg
                key={c}
                view={view}
                cardId={c}
                flipKey={c}
                className={`${selected === c ? 'selected' : ''} ${usable ? 'usable' : ''} ${marked ? 'marked' : ''}`}
                // 3D: cards fan out like a held hand and can be dragged onto the board
                style={{ '--fan': (i - (all.length - 1) / 2) / Math.max(1, all.length - 1) } as React.CSSProperties}
                onPointerDown={use3D && usable && !inDiscard ? drag.onPointerDown(c) : undefined}
                onHover={zoomOn(c)}
                onClick={(e?: React.MouseEvent<HTMLElement>) => {
                  if (cardDrag.active) return;
                  if (inDiscard) setDiscardSel((d) => (d.includes(c) ? d.filter((x) => x !== c) : [...d, c]));
                  else if (usable) {
                    setPeek(null);
                    ix.selectCard(selected === c ? null : c);
                  } else {
                    ix.selectCard(null);
                    setPeek((p) => (p === c ? null : c));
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
                flipKey={c}
                className={`small ${selected === c ? 'selected' : ''} ${actions.some((a) => a.cardId === c && a.kind === 'use') ? 'usable' : ''}`}
                onClick={() => (actions.some((a) => a.cardId === c && a.kind === 'use') ? setSelected(selected === c ? null : c) : (setSelected(null), setPeek((p) => (p === c ? null : c))))}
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
                    onClick={() => (actions.some((a) => a.cardId === e.cardId && a.kind === 'use') ? setSelected(e.cardId) : (setSelected(null), setPeek((p) => (p === e.cardId ? null : e.cardId))))}
                  />
                  <span className={`tokens ${e.tokens === null ? 'perm' : ''} ${e.tokens === 1 ? 'expiring' : ''}`} title={effectTooltip(view, e, me)}>
                    {e.tokens === null ? '∞' : e.tokens}
                  </span>
                  {actions.some((a) => a.action.type === 'endEffect' && a.action.effectId === e.id) && (
                    <button className="small end-effect" onClick={() => run({ type: 'endEffect', effectId: e.id })}>
                      {t('game.end')}
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}
      </footer>
      {/* after the hand, outside the HUD's stacking context: the hand never covers them (wiz-war-89z) */}
      {myTurn && view.turn.phase === 'moveCast' && (
        <div ref={actionBar} className="action-bar" role="group" aria-label={t('game.actions')}>
          {actions
            .filter((a) => a.kind === 'endPhase')
            .map((a, i) => (
              <Button key={i} className="primary end-turn" data-tutorial="endMoveCast" onClick={() => run(a.action)}>
                {t('game.endMoveCast')}
              </Button>
            ))}
        </div>
      )}
      {myTurn && view.turn.phase === 'discardDraw' && mine?.hand && (
        <div ref={actionBar} className="action-bar discard-draw" role="group" aria-label={t('game.actions')}>
          {/* marked cards are discarded before the draw is offered: a draw ends the turn, and its count (Refill to 7
              especially) depends on what was discarded (wiz-war-qwx6) */}
          {!view.turn.flags.discarded && discardSel.length > 0 && (
            <Button className="primary" onClick={() => (api.act({ type: 'discard', cardIds: discardSel }), setDiscardSel([]))}>
              {t('game.discardN', { n: discardSel.length })}
            </Button>
          )}
          {actions
            .filter((a) => a.kind === 'draw' && (view.turn.flags.discarded || !discardSel.length))
            .map((a, i) => (
              <Button key={i} size={i === 0 ? 'md' : 'sm'} className={i === 0 ? 'primary' : ''} data-tutorial="draw" onClick={() => run(a.action)}>
                {engineText(a)}
              </Button>
            ))}
        </div>
      )}

      {myDecision && !squareChoice && !dirChoice && <Prompt view={view} actions={actions} api={api} deadline={st.timer?.playerId === me ? st.timer.deadline : null} version={st.version} />}

      {winner && !tutorial && (
        <div className="overlay">
          <Panel clasp className="panel endgame" role="dialog" aria-modal="true" aria-labelledby="endgame-title">
            <h2 id="endgame-title" className="endgame-title">
              {winner.id === me ? t('game.victory') : t('game.wins', { name: winner.name })}
            </h2>
            <PortraitStrip
              label={t('game.panel.wizards')}
              orientation="horizontal"
              wizards={view.players.map((p) => ({
                id: p.id,
                name: p.name,
                life: Math.max(0, p.life),
                colour: colorHex(p.color),
                pattern: patternImage(p.color, colorHex(p.color)),
                active: p.id === winner.id,
                out: !p.alive,
              }))}
            />
            <ul className="endgame-scores">
              {[...view.players]
                .sort((a, b) => b.vp - a.vp)
                .map((p) => (
                  <li key={p.id} data-winner={p.id === winner.id ? '' : undefined}>
                    <span className="swatch" style={patternBackground(p.color, colorHex(p.color))} />
                    {t(p.alive ? 'game.score' : 'game.scoreSlain', { name: p.name, vp: p.vp })}
                  </li>
                ))}
            </ul>
            <div className="endgame-actions">
              {st.match && onReplay && (
                <Button size="sm" onClick={() => onReplay(st.match!.id)}>
                  {t('lobby.replays.watch')}
                </Button>
              )}
              {st.match && !OFFLINE_MODE && (
                <a className="button endgame-download" href={`/api/matches/${st.match.id}/replay`} download>
                  {t('replay.download')}
                </a>
              )}
              {st.match && OFFLINE_MODE && (
                <Button size="sm" className="endgame-download" onClick={() => void import('./offline/replays').then((r) => r.downloadLocalReplay(st.match!.id))}>
                  {t('replay.download')}
                </Button>
              )}
              {st.match && OFFLINE_MODE && shareOk && (
                <Button size="sm" disabled={shared !== null} title={t('offline.share.help')} onClick={() => void import('./offline/replays').then((r) => r.shareResult(st.match!.id)).then(setShared)}>
                  {shared === null ? t('offline.share.button') : shared ? t('offline.share.done') : t('offline.share.failed')}
                </Button>
              )}
              <Button className="primary" onClick={api.leave} autoFocus>
                {t('game.backToLobby')}
              </Button>
            </div>
          </Panel>
        </div>
      )}
    </main>
  );
}

/** Move keyboard focus into a dialog when it opens: its default action (a confirm) if it has one. */
function focusFirst(el: HTMLDivElement | null) {
  if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('.respond-confirm') ?? el.querySelector<HTMLElement>('button, [tabindex]'))?.focus();
}

function Log({ view, unseenFrom, highlightFrom }: { view: GameView; unseenFrom?: number; highlightFrom?: number }) {
  const entries = view.log
    .filter((e) => e.type !== 'die')
    .slice(-120)
    .reverse(); // die events are shown as the rolling die, not as log lines
  // Settings → Accessibility "screen reader detail: brief": the log is there to read, not read out as it grows
  const [verbosity] = useSetting('accessibility.srVerbosity');
  return (
    <div className="panel log" role="log" aria-live={verbosity === 'brief' ? 'off' : 'polite'} aria-label={t('game.log')} tabIndex={0}>
      {entries.map((e) => {
        const p = e.playerId ? view.players.find((x) => x.id === e.playerId) : null;
        return (
          <div
            key={e.seq}
            className={`log-${e.type}${unseenFrom !== undefined && e.seq > unseenFrom ? ' log-unseen' : ''}${highlightFrom !== undefined && e.seq > highlightFrom ? ' log-highlight' : ''}`}
          >
            {highlightFrom !== undefined && e.seq > highlightFrom && <span className="sr-only">{t('game.logFromCard')}</span>}
            {unseenFrom !== undefined && e.seq > unseenFrom && <span className="sr-only">{t('game.catchUp.unseen')}</span>}
            {p && <span className="dot" style={patternBackground(p.color, colorHex(p.color))} />}
            {engineText(e)}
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
  const [counter, setCounter] = useState<{ card: string | null; variant: string | null; energy: string }>({ card: null, variant: null, energy: '' });
  const left = useSecondsLeft(deadline);
  useEffect(() => {
    setSel([]);
    setCounter({ card: null, variant: null, energy: '' });
    setResponded(false);
  }, [version]);
  // one answer per prompt: a second click before the server's reply would be rejected ("Nothing to respond to")
  const [responded, setResponded] = useState(false);
  useEffect(() => {
    if (!responded) return;
    const id = setTimeout(() => setResponded(false), 5000);
    return () => clearTimeout(id);
  }, [responded]);
  const respond = (a: Action) => {
    if (responded) return;
    setResponded(true);
    api.act(a);
  };

  if (d.kind === 'respond') {
    const frame = view.stack.find((f) => f.id === d.frameId);
    const caster = frame ? view.players.find((p) => p.id === frame.casterId) : null;
    const what = frame ? (frame.kind === 'punch' ? t('prompt.aPunch') : frame.kind === 'pickup' ? t('prompt.pickup') : cardName(frame.defId)) : t('prompt.something');
    const target = frame?.target.kind === 'wizard' ? view.players.find((p) => p.id === (frame.target as any).playerId)?.name : null;
    const groups = groupCounters(actions);
    const group = groups.find((g) => g.cardId === counter.card) ?? null;
    const variant = group?.variants.find((v) => v.key === counter.variant) ?? null;
    const cardOf = (c: string) => (view.cards[c] ? cardName(view.cards[c].defId) : '?');
    const energyKeys = variant ? energyOptions(variant.actions, cardOf, t('game.noBoost')) : new Map<string, string>();
    const energyKey = energyKeys.has(counter.energy) ? counter.energy : '';
    const chosen = variant ? (filterByEnergy(variant.actions, energyKey)[0] ?? variant.actions[0]) : null;
    const variantLabel = (a: LegalAction) => {
      const tg = a.msg?.params?.target;
      return tg === undefined ? engineText(a) : typeof tg === 'object' && tg !== null ? msgText(tg as Msg) : String(tg);
    };
    return (
      <div className="overlay">
        <div className="panel prompt" role="dialog" aria-modal="true" aria-labelledby="prompt-title" ref={focusFirst} data-tutorial="respond">
          <h3 id="prompt-title">{t('prompt.respond')}</h3>
          <p>
            <strong>{caster?.name}</strong> — {what}
            {target ? t('prompt.targeting', { name: target }) : ''}
          </p>
          {frame?.cardId && CARD_DEFS[frame.defId] && <p className="small card-text">{cardRulesText(frame.defId)}</p>}
          {!group && (
            <div className="options" role="group" aria-label={t('prompt.counters')} tabIndex={0}>
              {groups.map((g) => (
                <button
                  key={g.cardId}
                  className="menu-item counter-choice"
                  data-def={view.cards[g.cardId]?.defId}
                  onClick={() => setCounter({ card: g.cardId, variant: g.variants.length === 1 ? g.variants[0].key : null, energy: '' })}
                >
                  <CardImg view={view} cardId={g.cardId} className="small" inert />
                  <span>{cardOf(g.cardId)}</span>
                </button>
              ))}
            </div>
          )}
          {group && (
            <div className="respond-step" ref={focusFirst} key={`${group.cardId}|${variant?.key ?? ''}`}>
              <div className="row">
                <CardImg view={view} cardId={group.cardId} className="small" />
                <div>
                  <strong>{cardOf(group.cardId)}</strong>
                  {view.cards[group.cardId] && CARD_DEFS[view.cards[group.cardId].defId] && <p className="small card-text">{cardRulesText(view.cards[group.cardId].defId)}</p>}
                </div>
              </div>
              {!variant && (
                <div className="options" role="group" aria-label={t('prompt.counterTargets')} tabIndex={0}>
                  {group.variants.map((v) => (
                    <button key={v.key} className="menu-item" onClick={() => setCounter({ ...counter, variant: v.key, energy: '' })}>
                      {variantLabel(v.actions[0])}
                    </button>
                  ))}
                </div>
              )}
              {variant && (
                <>
                  {group.variants.length > 1 && <p className="small">{t('prompt.counterTarget', { target: variantLabel(variant.actions[0]) })}</p>}
                  {energyKeys.size > 1 && (
                    <div className="row wrap" role="group" aria-label={t('prompt.counterEnergy')}>
                      {[...energyKeys.entries()].map(([k, label]) => (
                        <button key={k} className={`chip ${k === energyKey ? 'on' : ''}`} aria-pressed={k === energyKey} onClick={() => setCounter({ ...counter, energy: k })}>
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="row">
                <button onClick={() => setCounter(variant && group.variants.length > 1 ? { ...counter, variant: null, energy: '' } : { card: null, variant: null, energy: '' })}>
                  {t('prompt.back')}
                </button>
                {chosen && (
                  <Button className="primary respond-confirm" busy={responded} onClick={() => respond(chosen.action)}>
                    {t('prompt.counterConfirm', { action: engineText(chosen) })}
                  </Button>
                )}
              </div>
            </div>
          )}
          <div className="row end">
            {/* Pass is the default until a counter is chosen; then confirming it is */}
            <Button size={group ? 'sm' : 'md'} className={group ? '' : 'primary'} busy={responded} onClick={() => respond({ type: 'respond', cardId: null })}>
              {left !== null ? t('prompt.passSeconds', { n: left }) : t('prompt.pass')}
            </Button>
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
            {t('prompt.discardTitle', { n: d.count })} <Countdown deadline={deadline} label={t('game.timeToChoose')} />
          </h3>
          <p className="small muted">{t('prompt.overLimit')}</p>
          <div className="hand">
            {me.hand?.map((c) => (
              <CardImg
                key={c}
                view={view}
                cardId={c}
                className={sel.includes(c) ? 'marked' : 'usable'}
                onClick={() => setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : s.length < d.count ? [...s, c] : s))}
              />
            ))}
          </div>
          <div className="row end">
            <Button className="primary" disabled={sel.length !== d.count} onClick={() => api.act({ type: 'discard', cardIds: sel })}>
              {t('prompt.discardCount', { sel: sel.length, n: d.count })}
            </Button>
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
          {engineText({ prompt: d.prompt, msg: d.promptMsg })} <Countdown deadline={deadline} label={t('game.timeToChoose')} />
        </h3>
        <div className="options" role="group" aria-label={t('prompt.choices')} tabIndex={0}>
          {d.options.map((o) =>
            view.cards[o.id] ? (
              <CardImg
                key={o.id}
                view={view}
                cardId={o.id}
                className={sel.includes(o.id) ? 'marked' : 'usable'}
                onClick={() => (pick === 1 ? api.act({ type: 'choose', optionIds: [o.id] }) : setSel((s) => (s.includes(o.id) ? s.filter((x) => x !== o.id) : s.length < pick ? [...s, o.id] : s)))}
              />
            ) : (
              <button
                key={o.id}
                className={`menu-item ${sel.includes(o.id) ? 'on' : ''}`}
                onClick={() => (pick === 1 ? api.act({ type: 'choose', optionIds: [o.id] }) : setSel((s) => (s.includes(o.id) ? s.filter((x) => x !== o.id) : s.length < pick ? [...s, o.id] : s)))}
              >
                {engineText(o)}
              </button>
            ),
          )}
        </div>
        {pick > 1 && (
          <div className="row end">
            <Button className="primary" disabled={sel.length < min} onClick={() => api.act({ type: 'choose', optionIds: sel })}>
              {t('prompt.confirmCount', { sel: sel.length, pick })}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

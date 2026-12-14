// React state + handlers for game interaction, shared by the 2D and 3D boards (wiz-war-7cc.2).
import { CARD_DEFS, type Action, type GameView, type LegalAction, type Pos } from '@wizwar/engine';
import { useEffect, useMemo, useState } from 'react';
import { cardName, t } from './i18n';
import { boardView, cueEnd, cuesFor, dirChoiceOf, nextCue, screenToDir, type BoardCue, type ScreenKey } from './dirCues';
import { getSetting, useSetting } from './settings';
import { keyAction } from './keymap';
import {
  confirmReason,
  destinationsFor,
  pieceSquare,
  candidateActions,
  energyOptions,
  filterByEnergy,
  highlightsFor,
  matchesForTarget,
  moveSquaresFor,
  splitByOrigin,
  squareChoiceOf,
  untargeted,
  type BoardTarget,
  type Destination,
} from './interaction';

/** The move keys (keymap.ts) as the screen directions they point. */
const MOVE_KEYS: Record<string, ScreenKey> = { moveUp: 'up', moveRight: 'right', moveDown: 'down', moveLeft: 'left' };

export interface InteractionInput {
  view: GameView;
  me: string | null;
  actions: LegalAction[];
  /** increments with every new server state */
  version: number;
  act: (a: Action) => void;
}

export function useGameInteraction({ view, me, actions, version, act }: InteractionInput) {
  const mine = view.players.find((p) => p.id === me) ?? null;
  const [selected, setSelected] = useState<string | null>(null);
  const [energy, setEnergy] = useState<string | null>(null);
  const [astralMode, setAstralMode] = useState(false);
  const [menu, setMenu] = useState<LegalAction[] | null>(null);
  const [discardSel, setDiscardSel] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  // the direction cue chosen with the arrow keys, and the one under the pointer (wiz-war-3e3.15)
  const [cueFocus, setCueFocus] = useState<string | null>(null);
  const [cueHover, setCueHover] = useState<string | null>(null);
  // an action waiting on the player's confirmation (Gameplay settings: confirm ending the turn or casting)
  const [confirming, setConfirming] = useState<{ action: Action; reason: 'end' | 'cast' } | null>(null);
  const [showMoves] = useSetting('gameplay.showMoves');
  // a card moving a piece (Mental Force, Teleport Foe): its landing squares picked on the board, then confirmed
  // (wiz-war-qkjt)
  const [dests, setDests] = useState<Destination[] | null>(null);
  const [dest, setDest] = useState<string | null>(null);
  const cancelDests = () => {
    setDests(null);
    setDest(null);
  };

  // reset transient selections whenever a new state arrives
  useEffect(() => {
    setMenu(null);
    setPicked([]);
    setCueFocus(null);
    setCueHover(null);
    setConfirming(null);
    cancelDests();
    if (selected && !actions.some((a) => a.cardId === selected)) setSelected(null);
    setDiscardSel((d) => d.filter((c) => mine?.hand?.includes(c)));
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = view.pending[0];
  const myDecision = !!pending && pending.playerId === me;
  const squareChoice = squareChoiceOf(view, me);
  const active = view.players[view.turn.active];
  const myTurn = active?.id === me && !pending && view.stack.length === 0;

  const candidates = useMemo(() => candidateActions(actions, selected, myDecision), [actions, selected, myDecision]);
  const origin = splitByOrigin(candidates, astralMode);
  const nameOf = (c: string) => (view.cards[c] ? cardName(view.cards[c].defId) : '?');
  const energyKeys = useMemo(() => energyOptions(origin.actions, nameOf, t('game.noBoost')), [origin.actions, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const energyKey = energy !== null && energyKeys.has(energy) ? energy : '';
  const filtered = filterByEnergy(origin.actions, energyKey);
  const destPicked = dests?.find((d) => d.key === dest) ?? null;
  // the way to the picked landing square is drawn as marked squares (markedSquares), so it is left out of the lit ones
  const highlights = useMemo(() => {
    if (!dests) return highlightsFor(filtered, squareChoice, picked);
    const way = new Set(destPicked?.path.map((p) => `${p.x},${p.y}`));
    return new Set(dests.filter((d) => !way.has(d.key)).map((d) => `sq:${d.key}`));
  }, [filtered, squareChoice, picked, dests, destPicked]);
  // a creature acting (Bestial Forces): its steps are the moves on the board
  const acting = view.turn.activation ? (view.creatures?.find((c) => c.id === view.turn.activation!.creatureId) ?? null) : null;
  const moveSquares = useMemo(
    () => (selected || !myTurn ? new Map<string, Action>() : moveSquaresFor(actions, view.board, mine?.pos ?? null, acting?.pos ?? null)),
    [actions, selected, myTurn, mine, view.board, acting],
  );

  const dirChoice = dirChoiceOf(view, me);
  const cues = useMemo<BoardCue[]>(() => cuesFor(view, me, menu ?? (selected ? filtered : [])), [view, me, menu, selected, filtered]);

  const run = (a: Action, confirmed = false) => {
    const reason = confirmed ? null : confirmReason(a, actions, { confirmEnd: getSetting('gameplay.confirmEnd'), confirmCast: getSetting('gameplay.confirmCast') });
    if (reason) return setConfirming({ action: a, reason });
    setConfirming(null);
    act(a);
    setMenu(null);
    cancelDests();
    if (a.type === 'cast' || a.type === 'useItem') setSelected(null);
  };

  const onTarget = (clicked: BoardTarget, ground?: Pos) => {
    // a piece (treasure, object, wizard) standing on or in front of a square takes the pointer first: when
    // clicking it does nothing for the piece, it is a click on the square under the pointer behind it (3D), or
    // the piece's own square
    const under = pieceSquare(clicked, view);
    const onSquare = under ? ({ kind: 'square', pos: under } as const) : null;
    const behind = ground && clicked.kind !== 'square' ? ({ kind: 'square', pos: ground } as const) : null;
    // a click on where a direction cue ends picks it (when only one ends there)
    for (const sq of [clicked.kind === 'square' ? clicked.pos : null, behind?.pos, under]) {
      const ends = sq ? cues.filter((c) => cueEnd(c).x === sq.x && cueEnd(c).y === sq.y) : [];
      if (ends.length === 1) return run(ends[0].action);
      if (ends.length > 1 && !dirChoice) break;
    }
    if (dirChoice) return;
    if (dests) {
      // a tap on a landing square picks it (a second tap on the picked one confirms); on a piece, its square
      for (const sq of [clicked.kind === 'square' ? clicked.pos : null, behind?.pos, under]) {
        const d = sq && dests.find((x) => x.pos.x === sq.x && x.pos.y === sq.y);
        if (d) return d.key === dest ? run(d.action.action) : setDest(d.key);
      }
      return;
    }
    if (squareChoice) {
      const t = clicked.kind === 'square' ? clicked : behind && squareChoice.options.some((o) => o.id === `${behind.pos.x},${behind.pos.y}`) ? behind : onSquare;
      if (!t) return;
      const id = `${t.pos.x},${t.pos.y}`;
      if (!squareChoice.options.some((o) => o.id === id)) return;
      const pick = squareChoice.pick ?? 1;
      if (pick === 1) return run({ type: 'choose', optionIds: [id] });
      setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < pick ? [...p, id] : p));
      return;
    }
    const handle = (t: BoardTarget) => {
      const matches = matchesForTarget(filtered, t, view);
      const ds = matches.length > 1 ? destinationsFor(matches, view) : null;
      if (matches.length === 1) run(matches[0].action);
      else if (ds) {
        setDests(ds);
        setDest(null);
        setMenu(null);
      } else if (matches.length > 1) setMenu(matches);
      return matches.length > 0;
    };
    const move = (t: BoardTarget) => {
      const a = t.kind === 'square' && !selected ? moveSquares.get(`${t.pos.x},${t.pos.y}`) : undefined;
      if (a) run(a);
      return !!a;
    };
    // a tap on the square of your creature activates it, before it would walk your wizard there (Bestial Forces)
    const sqAt = clicked.kind === 'square' ? clicked.pos : behind?.pos;
    const wake =
      !selected && sqAt
        ? actions.find((a) => a.action.type === 'activateCreature' && view.creatures?.some((c) => c.id === (a.action as { creatureId: string }).creatureId && c.pos.x === sqAt.x && c.pos.y === sqAt.y))
        : undefined;
    if (wake) return run(wake.action);
    if (move(clicked) || handle(clicked)) return;
    if (behind && (move(behind) || handle(behind))) return;
    if (onSquare && !move(onSquare)) handle(onSquare);
  };

  const selectCard = (cardId: string | null) => {
    setSelected(cardId);
    setEnergy(null);
    setAstralMode(false);
  };

  // keyboard: arrows/WASD move (or pick a direction cue) the way they point on screen, Enter confirms a cue,
  // Escape cancels
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))) return;
      // Shift + arrows / WASD pan the camera
      const k = e.shiftKey || e.ctrlKey || e.metaKey || e.altKey ? undefined : MOVE_KEYS[keyAction(e.key) ?? ''];
      const d = k && screenToDir(k, boardView.yaw);
      if (d && cues.length) {
        const c = nextCue(cues, d, cueFocus);
        if (c) {
          e.preventDefault();
          setCueFocus(c.key);
          setCueHover(null);
        }
        return;
      }
      if (e.key === 'Enter' && cueFocus && !el?.closest?.('button, a, summary, select')) {
        const c = cues.find((x) => x.key === cueFocus);
        if (c) {
          e.preventDefault();
          run(c.action);
          return;
        }
      }
      if (d && actions.some((a) => a.action.type === 'move' && a.action.dir === d)) {
        e.preventDefault();
        act({ type: 'move', dir: d });
      }
      // the acting creature: arrows step it, A lists its attacks, Escape ends its activation (Bestial Forces)
      const step = d && actions.find((a) => a.action.type === 'creatureMove' && a.action.dir === d);
      if (step) {
        e.preventDefault();
        act(step.action);
      }
      const attacks = actions.filter((a) => a.kind === 'creatureAttack' || a.kind === 'creatureCast');
      if (keyAction(e.key) === 'creatureAttack' && !e.ctrlKey && !e.metaKey && attacks.length) {
        e.preventDefault();
        setMenu(attacks);
        return;
      }
      if (e.key === 'Escape' && actions.some((a) => a.action.type === 'endActivation') && !menu && !selected) {
        e.preventDefault();
        act({ type: 'endActivation' });
        return;
      }
      if (e.key === 'Escape' && dests) {
        e.preventDefault();
        cancelDests();
        return;
      }
      if (e.key === 'Escape') {
        setSelected(null);
        setMenu(null);
        setCueFocus(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, act, cues, cueFocus, menu, selected, dests]); // eslint-disable-line react-hooks/exhaustive-deps

  // e2e tests read which cue the keys picked
  (window as unknown as { __wizwarActiveCue?: () => BoardCue | undefined }).__wizwarActiveCue = () => cues.find((c) => c.key === cueFocus);

  return {
    mine,
    pending,
    myDecision,
    myTurn,
    active,
    squareChoice,
    dirChoice,
    /** direction choices drawn on the board, the one picked with the keys, and the one under the pointer */
    cues,
    cueFocus,
    setCueFocus,
    cueHover,
    setCueHover,
    selected,
    selectCard,
    setSelected,
    energyKeys,
    energyKey,
    setEnergy,
    astral: { ...origin, setMode: setAstralMode },
    candidates,
    filtered,
    nonTargeted: untargeted(filtered),
    highlights,
    moveSquares,
    /** squares to draw as movement/picked */
    markedSquares: destPicked ? new Set(destPicked.path.map((p) => `${p.x},${p.y}`)) : squareChoice ? new Set(picked) : showMoves ? new Set<string>(moveSquares.keys()) : new Set<string>(),
    picked,
    setPicked,
    /** landing squares to pick on the board (a card that moves a piece), the one picked, and cancelling */
    dests,
    destPicked,
    setDest,
    cancelDests,
    menu,
    setMenu,
    discardSel,
    setDiscardSel,
    onTarget,
    run,
    confirming,
    setConfirming,
  };
}

export type GameInteraction = ReturnType<typeof useGameInteraction>;

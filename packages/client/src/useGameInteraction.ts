// React state + handlers for game interaction, shared by the 2D and 3D boards (wiz-war-7cc.2).
import { CARD_DEFS, type Action, type GameView, type LegalAction, type Pos } from '@wizwar/engine';
import { useEffect, useMemo, useState } from 'react';
import { cardName, t } from './i18n';
import {
  pieceSquare,
  candidateActions,
  energyOptions,
  filterByEnergy,
  highlightsFor,
  KEY_DIRS,
  matchesForTarget,
  moveSquaresFor,
  splitByOrigin,
  squareChoiceOf,
  untargeted,
  type BoardTarget,
} from './interaction';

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

  // reset transient selections whenever a new state arrives
  useEffect(() => {
    setMenu(null);
    setPicked([]);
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
  const highlights = useMemo(() => highlightsFor(filtered, squareChoice, picked), [filtered, squareChoice, picked]);
  const moveSquares = useMemo(
    () => (selected || !myTurn ? new Map() : moveSquaresFor(actions, view.board, mine?.pos ?? null)),
    [actions, selected, myTurn, mine, view.board],
  );

  const run = (a: Action) => {
    act(a);
    setMenu(null);
    if (a.type === 'cast' || a.type === 'useItem') setSelected(null);
  };

  const onTarget = (clicked: BoardTarget, ground?: Pos) => {
    // a piece (treasure, object, wizard) standing on or in front of a square takes the pointer first: when
    // clicking it does nothing for the piece, it is a click on the square under the pointer behind it (3D), or
    // the piece's own square
    const under = pieceSquare(clicked, view);
    const onSquare = under ? ({ kind: 'square', pos: under } as const) : null;
    const behind = ground && clicked.kind !== 'square' ? ({ kind: 'square', pos: ground } as const) : null;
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
      if (matches.length === 1) run(matches[0].action);
      else if (matches.length > 1) setMenu(matches);
      return matches.length > 0;
    };
    const move = (t: BoardTarget) => {
      const dir = t.kind === 'square' && !selected ? moveSquares.get(`${t.pos.x},${t.pos.y}`) : undefined;
      if (dir) run({ type: 'move', dir });
      return !!dir;
    };
    if (move(clicked) || handle(clicked)) return;
    if (behind && (move(behind) || handle(behind))) return;
    if (onSquare && !move(onSquare)) handle(onSquare);
  };

  const selectCard = (cardId: string | null) => {
    setSelected(cardId);
    setEnergy(null);
    setAstralMode(false);
  };

  // keyboard: arrows/WASD move, Escape cancels
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      // Shift + arrows / WASD pan the 3D camera
      const d = e.shiftKey || e.ctrlKey || e.metaKey || e.altKey ? undefined : KEY_DIRS[e.key];
      if (d && actions.some((a) => a.action.type === 'move' && a.action.dir === d)) {
        e.preventDefault();
        act({ type: 'move', dir: d });
      }
      if (e.key === 'Escape') {
        setSelected(null);
        setMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, act]);

  return {
    mine,
    pending,
    myDecision,
    myTurn,
    active,
    squareChoice,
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
    markedSquares: squareChoice ? new Set(picked) : new Set<string>(moveSquares.keys()),
    picked,
    setPicked,
    menu,
    setMenu,
    discardSel,
    setDiscardSel,
    onTarget,
    run,
  };
}

export type GameInteraction = ReturnType<typeof useGameInteraction>;

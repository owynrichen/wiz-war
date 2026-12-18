// The sandbox screen (specs/012-card-creator US3): the normal game screen over a local match (sandboxGame.ts), the
// AI's turns computed in a worker. Loaded lazily from the Workshop, with the game screen.
import { applyActionMut, listActions, newGame, packUsesSchools, RuleError, viewFor, type Action, type CustomCard, type GameState, type MatchConfig } from '@wizwar/engine';
import { ensureSchools, schoolsLoaded } from '../expansions';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Api, St } from '../App';
import { Game } from '../Game';
import { msgText, t } from '../i18n';
import { Button, IconButton, Loading, Panel, Toast, ToastRegion } from '../ui';
import { useViewMode } from '../viewMode';
import { AI, DEFAULT_SETUP, HUMAN, sandboxConfig, type SandboxSetup } from './sandboxGame';
import { snapshot, type Snapshot } from './snapshot';
import { showCard } from './customCards';
import './workshop.css';

// the result panel and the set-up dialog load when first shown (specs/016-workshop-improvements: Workshop budget)
const SandboxResult = lazy(() => import('./SandboxResult'));
const SandboxSetupDialog = lazy(() => import('./SandboxSetup'));

type Move = { playerId: string; action: Action };

/** Asks the worker (or, without workers, the AI on this thread) for the AI's next action. */
function aiMover() {
  let worker: Worker | null = null;
  try {
    worker = typeof Worker === 'function' ? new Worker(new URL('./sandbox.worker.ts', import.meta.url), { type: 'module' }) : null;
  } catch {
    worker = null;
  }
  let next = 0;
  let failed: string | null = null;
  const waiting = new Map<number, (r: { action?: Action | null; error?: string }) => void>();
  if (worker) {
    worker.onmessage = (e) => waiting.get(e.data.id)?.(e.data);
    // a worker that fails to load (or a chunk it imports) answers no one: fail every waiting ask, and every later
    // one at once (it can fail before the opponent's first turn), visibly
    const fail = (e: Event) => {
      failed = (e as ErrorEvent).message || t('workshop.sandbox.workerFailed');
      for (const r of [...waiting.values()]) r({ error: failed });
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
  }
  return {
    ask(config: GameState['config'], actions: Move[], seed: number): Promise<{ action?: Action | null; error?: string }> {
      if (!worker)
        return import('@wizwar/ai').then(({ chooseAction }) => {
          const s = newGame(config);
          for (const a of actions) applyActionMut(s, a);
          return { action: chooseAction(s, AI, { style: 'tactical', seed, budgetMs: 400 }) };
        });
      if (failed) return Promise.resolve({ error: failed });
      const id = ++next;
      return new Promise((ok) => {
        waiting.set(id, (r) => (waiting.delete(id), ok(r)));
        worker!.postMessage({ id, config, actions, playerId: AI, seed });
        // never wait forever: the AI's budget is 400 ms, so a worker silent for a minute (even on a slow, busy device) is
        // a broken one
        setTimeout(() => waiting.get(id)?.({ error: t('workshop.sandbox.aiTimeout') }), 60000);
      });
    },
    stop: () => worker?.terminate(),
  };
}

/** A card that uses an expansion's mechanics (createHex) brings that code in before the practice match starts (wiz-war-pjh.5). */
export default function Sandbox({ card, onBack }: { card: CustomCard; onBack: () => void }) {
  const schools = packUsesSchools({ cards: [card] });
  const [ready, setReady] = useState(() => schoolsLoaded(schools));
  useEffect(() => {
    if (!ready) void ensureSchools(schools).then(() => setReady(true));
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return ready ? <SandboxGame card={card} onBack={onBack} /> : <p className="muted">{t('workshop.sandbox.opening')}</p>;
}

/** The opponent's quiet answer when the player skips its turn: pass, end the turn, keep its hand. */
function passive(s: GameState): Action | null {
  const legal = listActions(s, AI);
  if (!legal.length) return null;
  const pick = (type: Action['type'], ok: (a: Action) => boolean = () => true) => legal.find((x) => x.action.type === type && ok(x.action))?.action;
  return (
    pick('respond', (a) => a.type === 'respond' && !a.cardId) ?? pick('endActivation') ?? pick('endMoveCast') ?? pick('draw') ?? pick('discard') ?? pick('choose') ?? legal[legal.length - 1].action
  );
}

function SandboxGame({ card, onBack }: { card: CustomCard; onBack: () => void }) {
  const viewMode = useViewMode();
  const names = useMemo(() => ({ me: t('workshop.sandbox.you'), ai: t('workshop.sandbox.opponent') }), []);
  const seed = useMemo(() => `sandbox-${card.id}-${Date.now()}`, [card.id]);
  const [setup, setSetup] = useState<SandboxSetup>(DEFAULT_SETUP);
  // the match: rebuilt (from its config and moves, the engine is deterministic) by Reset, Cast again and set-ups
  const game = useRef<{ config: MatchConfig; s: GameState } | null>(null);
  if (!game.current) {
    showCard(card);
    const config = sandboxConfig(card, names, seed, setup);
    game.current = { config, s: newGame(config) };
  }
  const { s, config } = game.current;
  const moves = useRef<Move[]>([]);
  // bumped by every rebuild: an AI answer for an older match is dropped
  const gen = useRef(0);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const [cast, setCast] = useState<{ at: Snapshot; moveIndex: number } | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const thinking = useRef(false);
  // the opponent's worker: started again by Reset after it failed (a load error, a silence)
  const [ai, setAi] = useState(aiMover);
  useEffect(() => () => ai.stop(), [ai]);
  const [aiBroke, setAiBroke] = useState(false);
  const aiBrokeRef = useRef(false);

  const rebuild = useCallback((next: SandboxSetup, config: MatchConfig, keep = 0) => {
    const s = newGame(config);
    const kept = moves.current.slice(0, keep);
    try {
      for (const m of kept) applyActionMut(s, m);
    } catch (e) {
      setBroken((e as Error).message);
    }
    game.current = { config, s };
    moves.current = kept;
    gen.current++;
    thinking.current = false;
    setSetup(next);
    setCast(null);
    setError(null);
    setBroken(null);
    if (aiBrokeRef.current) setAi(aiMover());
    aiBrokeRef.current = false;
    setAiBroke(false);
    setVersion((v) => v + 1);
  }, []);

  const apply = useCallback((m: Move) => {
    const { s } = game.current!;
    // the player's cast: what the match was like just before, for "What your card did" and Cast again
    const castNow = m.playerId === HUMAN && m.action.type === 'cast' ? { at: snapshot(s, s.cards[m.action.cardId]?.defId ?? ''), moveIndex: moves.current.length } : null;
    try {
      applyActionMut(s, m);
      moves.current.push(m);
      if (castNow) setCast(castNow);
      setError(null);
    } catch (e) {
      // an illegal move is the player's to fix; anything else is a broken card or engine bug: stop the sandbox
      if (e instanceof RuleError) setError(e.msg ? msgText(e.msg) : e.message);
      else setBroken((e as Error).message);
    }
    setVersion((v) => v + 1);
  }, []);
  const whose = s.pending[0]?.playerId ?? s.players[s.turn.active]?.id;
  useEffect(() => {
    // `thinking` is a ref, not state: as state, setting it re-ran this effect, whose cleanup cleared the pending
    // timeout before the AI was ever asked, so the AI's first turn never started (wiz-war-6hqg)
    if (broken || s.winner || whose !== AI || thinking.current) return;
    const h = setTimeout(() => {
      thinking.current = true;
      const mine = gen.current;
      void ai.ask(config, [...moves.current], moves.current.length).then((r) => {
        if (mine !== gen.current) return;
        thinking.current = false;
        if (r.error) {
          aiBrokeRef.current = true;
          setAiBroke(true);
          return setBroken(r.error);
        }
        // like the server's AI seats: an action the engine refuses (or none) falls back to the last legal one
        let m: Move | null = r.action ? { playerId: AI, action: r.action } : null;
        if (m) {
          try {
            applyActionMut(s, m);
          } catch (e) {
            if (!(e instanceof RuleError)) return setBroken((e as Error).message);
            m = null;
          }
        }
        if (!m) {
          const acts = listActions(s, AI);
          if (!acts.length) return setBroken(t('workshop.sandbox.aiStuck'));
          m = { playerId: AI, action: acts[acts.length - 1].action };
          try {
            applyActionMut(s, m);
          } catch (e) {
            return setBroken((e as Error).message);
          }
        }
        moves.current.push(m);
        setVersion((v) => v + 1);
      });
    }, 150);
    return () => clearTimeout(h);
  }, [version, whose, broken, ai, config, s]);

  /** Skip the opponent's turn: it passes and ends its turn at once, until it is the player's move again. */
  const skip = useCallback(() => {
    const { s } = game.current!;
    gen.current++;
    thinking.current = false;
    for (let i = 0; i < 200 && !s.winner; i++) {
      const who = s.pending[0]?.playerId ?? s.players[s.turn.active]?.id;
      if (who !== AI) break;
      const a = passive(s);
      if (!a) break;
      try {
        applyActionMut(s, { playerId: AI, action: a });
        moves.current.push({ playerId: AI, action: a });
      } catch (e) {
        setBroken((e as Error).message);
        break;
      }
    }
    setVersion((v) => v + 1);
  }, []);

  const st = useMemo<St>(
    () =>
      ({
        connected: true,
        guestId: 'sandbox',
        name: t('workshop.sandbox.you'),
        look: null,
        lookChosen: true,
        serverVersion: null,
        servedClientVersion: null,
        lobby: [],
        match: null,
        seat: HUMAN,
        view: viewFor(s, HUMAN),
        actions: broken || s.winner ? [] : listActions(s, HUMAN),
        error: null,
        timer: null,
        version,
        ...(cast ? { highlightFrom: cast.at.seq } : {}),
      }) as St,
    [s, version, broken, cast],
  );
  const api = useMemo(() => ({ act: (a: Action) => apply({ playerId: HUMAN, action: a }), leave: onBack, ready: () => {} }) as unknown as Api, [apply, onBack]);

  const reset = () => rebuild(setup, config);
  const castAgain = () => cast && rebuild(setup, config, cast.moveIndex);
  // the floating bar over the board is compact (icon buttons, named by their tooltips and labels); the Menu panel on
  // phones lists the same tools as text buttons
  const tools = (compact: boolean) => {
    if (compact)
      return (
        <>
          <Button size="sm" className="sandbox-back" onClick={onBack}>
            {t('workshop.sandbox.back')}
          </Button>
          <IconButton icon="↺" label={t('workshop.sandbox.reset')} onClick={reset} />
          <IconButton icon="⟳" label={t('workshop.sandbox.castAgain')} onClick={castAgain} disabled={!cast} />
          <IconButton icon="⚙" label={t('workshop.sandbox.setup')} onClick={() => setSetupOpen(true)} />
          <IconButton icon="⏭" label={t('workshop.sandbox.skip')} onClick={skip} disabled={whose !== AI || !!s.winner} />
        </>
      );
    return (
      <>
        <Button size="sm" className="sandbox-back" onClick={onBack}>
          {t('workshop.sandbox.back')}
        </Button>
        <Button size="sm" onClick={reset}>
          {t('workshop.sandbox.reset')}
        </Button>
        <Button size="sm" onClick={castAgain} disabled={!cast}>
          {t('workshop.sandbox.castAgain')}
        </Button>
        <Button size="sm" onClick={() => setSetupOpen(true)}>
          {t('workshop.sandbox.setup')}
        </Button>
        <Button size="sm" onClick={skip} disabled={whose !== AI || !!s.winner}>
          {t('workshop.sandbox.skip')}
        </Button>
      </>
    );
  };
  const setupDialog = setupOpen && (
    <Suspense fallback={<Loading variant="overlay" />}>
      <SandboxSetupDialog
        value={setup}
        onClose={() => setSetupOpen(false)}
        onStart={(next) => {
          setSetupOpen(false);
          void import('./SandboxSetup').then(({ setupConfig }) => rebuild(next, setupConfig(card, names, seed, next)));
        }}
      />
    </Suspense>
  );

  if (broken)
    return (
      <main className="workshop-broken center">
        <Panel as="section" aria-labelledby="sandbox-broken">
          <h1 id="sandbox-broken">{t('workshop.sandbox.broken')}</h1>
          <p>{t(aiBroke ? 'workshop.sandbox.aiBrokenHelp' : 'workshop.sandbox.brokenHelp')}</p>
          <pre dir="ltr">{broken}</pre>
          <div className="sandbox-broken-actions">
            <Button onClick={reset}>{t('workshop.sandbox.reset')}</Button>
            <Button onClick={() => void navigator.clipboard?.writeText(`${card.id} ${broken}`)}>{t('workshop.sandbox.copy')}</Button>
            <Button onClick={onBack}>{t('workshop.sandbox.back')}</Button>
          </div>
        </Panel>
      </main>
    );
  return (
    <>
      {/* the tools are also in the game's Menu panel (phones hide the floating bar under the HUD) */}
      <Game st={st} api={api} view3d={viewMode.mode === '3d'} controls={<div className="sandbox-menu">{tools(false)}</div>} />
      <div className="sandbox-bar" role="toolbar" aria-label={t('workshop.sandbox.tools')}>
        {tools(true)}
      </div>
      {cast && (
        <Suspense
          fallback={
            <div className="sandbox-result">
              <Loading variant="inline" />
            </div>
          }
        >
          <SandboxResult key={cast.at.seq} at={cast.at} now={s} version={version} onClose={() => setCast(null)} />
        </Suspense>
      )}
      {setupDialog}
      <ToastRegion>
        {error && (
          <Toast tone="error" onDismiss={() => setError(null)}>
            {error}
          </Toast>
        )}
      </ToastRegion>
    </>
  );
}

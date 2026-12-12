// The sandbox screen (specs/012-card-creator US3): the normal game screen over a local match (sandboxGame.ts), the
// AI's turns computed in a worker. Loaded lazily from the Workshop, with the game screen.
import { applyActionMut, listActions, newGame, packUsesExpansions, RuleError, viewFor, type Action, type CustomCard, type GameState } from '@wizwar/engine';
import { ensureExpansions, expansionsLoaded } from '../expansions';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Api, St } from '../App';
import { Game } from '../Game';
import { msgText, t } from '../i18n';
import { Button, Panel, Toast, ToastRegion } from '../ui';
import { useViewMode } from '../viewMode';
import { AI, HUMAN, sandboxConfig } from './sandboxGame';
import { showCard } from './customCards';
import './workshop.css';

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
  const waiting = new Map<number, (r: { action?: Action | null; error?: string }) => void>();
  if (worker) worker.onmessage = (e) => waiting.get(e.data.id)?.(e.data);
  return {
    ask(config: GameState['config'], actions: Move[], seed: number): Promise<{ action?: Action | null; error?: string }> {
      if (!worker)
        return import('@wizwar/ai').then(({ chooseAction }) => {
          const s = newGame(config);
          for (const a of actions) applyActionMut(s, a);
          return { action: chooseAction(s, AI, { style: 'tactical', seed }) };
        });
      const id = ++next;
      return new Promise((ok) => {
        waiting.set(id, (r) => (waiting.delete(id), ok(r)));
        worker!.postMessage({ id, config, actions, playerId: AI, seed });
      });
    },
    stop: () => worker?.terminate(),
  };
}

/** A card that uses an expansion's mechanics (createHex) brings that code in before the practice match starts (wiz-war-pjh.5). */
export default function Sandbox({ card, onBack }: { card: CustomCard; onBack: () => void }) {
  const expIds = packUsesExpansions({ cards: [card] });
  const needExp = expIds.length > 0;
  const [ready, setReady] = useState(() => !needExp || expansionsLoaded(expIds));
  useEffect(() => {
    if (!ready) void ensureExpansions(expIds).then(() => setReady(true));
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return ready ? <SandboxGame card={card} onBack={onBack} /> : <p className="muted">{t('workshop.sandbox.opening')}</p>;
}

function SandboxGame({ card, onBack }: { card: CustomCard; onBack: () => void }) {
  const viewMode = useViewMode();
  const [{ s, config }] = useState(() => {
    showCard(card);
    const config = sandboxConfig(card, { me: t('workshop.sandbox.you'), ai: t('workshop.sandbox.opponent') }, `sandbox-${card.id}-${Date.now()}`);
    return { s: newGame(config), config };
  });
  const moves = useRef<Move[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const ai = useMemo(aiMover, []);
  useEffect(() => () => ai.stop(), [ai]);

  const apply = useCallback(
    (m: Move) => {
      try {
        applyActionMut(s, m);
        moves.current.push(m);
        setError(null);
      } catch (e) {
        // an illegal move is the player's to fix; anything else is a broken card or engine bug: stop the sandbox
        if (e instanceof RuleError) setError(e.msg ? msgText(e.msg) : e.message);
        else setBroken((e as Error).message);
      }
      setVersion((v) => v + 1);
    },
    [s],
  );
  const whose = s.pending[0]?.playerId ?? s.players[s.turn.active]?.id;
  useEffect(() => {
    if (broken || s.winner || whose !== AI || thinking) return;
    setThinking(true);
    const h = setTimeout(() => {
      void ai.ask(config, [...moves.current], moves.current.length).then((r) => {
        setThinking(false);
        if (r.error) setBroken(r.error);
        else if (r.action) apply({ playerId: AI, action: r.action });
      });
    }, 500);
    return () => clearTimeout(h);
  }, [version, whose, broken, thinking, ai, apply, config, s]);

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
      }) as St,
    [s, version, broken],
  );
  const api = useMemo(() => ({ act: (a: Action) => apply({ playerId: HUMAN, action: a }), leave: onBack, ready: () => {} }) as unknown as Api, [apply, onBack]);

  if (broken)
    return (
      <main className="workshop-broken center">
        <Panel as="section" aria-labelledby="sandbox-broken">
          <h1 id="sandbox-broken">{t('workshop.sandbox.broken')}</h1>
          <p>{t('workshop.sandbox.brokenHelp')}</p>
          <pre dir="ltr">{broken}</pre>
          <Button onClick={onBack}>{t('workshop.sandbox.back')}</Button>
        </Panel>
      </main>
    );
  return (
    <>
      {/* also in the game's Menu panel; Leave returns to the editor too (phones hide the floating button under the HUD) */}
      <Game
        st={st}
        api={api}
        view3d={viewMode.mode === '3d'}
        controls={
          <Button size="sm" onClick={onBack}>
            {t('workshop.sandbox.back')}
          </Button>
        }
      />
      <Button size="sm" className="sandbox-back" onClick={onBack}>
        {t('workshop.sandbox.back')}
      </Button>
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

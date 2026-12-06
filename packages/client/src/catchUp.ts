// Multiplayer catch-up (wiz-war-19o): a player whose table finished late, or who reconnected, is sent the views of each
// move they missed. They play on the board one after another, quickly, through the same view-diff animation path as
// live play, and can be skipped; under reduced motion they are skipped at once with a summary. The server holds this
// player's own clock until they report they have caught up (or its time limit passes).
import { useEffect, useState } from 'react';
import type { GameView } from '@wizwar/engine';
import { getSetting, ANIM_SPEED } from './settings';
import { prefersReducedMotion } from './ui/motion';

export interface CatchUp {
  /** seq of the last chronicle entry the player had seen */
  from: number;
  views: GameView[];
  /** moves missed (views holds at most the last few dozen) */
  missed: number;
}

/** Time each missed move is shown for, ms, before the speed setting. */
export const CATCH_UP_STEP_MS = 700;

export function useCatchUp(catchUp: CatchUp | null | undefined, done: () => void) {
  const [step, setStep] = useState(0);
  const active = !!catchUp && catchUp.views.length > 0;
  useEffect(() => {
    setStep(0);
    if (catchUp && (!catchUp.views.length || prefersReducedMotion())) done();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catchUp]);
  useEffect(() => {
    if (!active) return;
    if (step >= catchUp!.views.length - 1) {
      const h = setTimeout(done, CATCH_UP_STEP_MS);
      return () => clearTimeout(h);
    }
    const h = setTimeout(() => setStep((s) => s + 1), CATCH_UP_STEP_MS / (ANIM_SPEED[getSetting('gameplay.animSpeed')] ?? 1));
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step, catchUp]);
  return { active, view: active ? catchUp!.views[Math.min(step, catchUp!.views.length - 1)] : null, step: step + 1, total: catchUp?.views.length ?? 0 };
}

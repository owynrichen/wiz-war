// The sandbox's AI opponent, off the main thread (specs/012-card-creator US3): rebuilds the match from its config and
// actions (the engine is deterministic) and answers with the AI's action.
import { applyActionMut, newGame, packUsesExpansions, type Action, type MatchConfig } from '@wizwar/engine';
import { chooseAction } from '@wizwar/ai';

let malefic: Promise<unknown> | null = null;
let bestial: Promise<unknown> | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; config: MatchConfig; actions: { playerId: string; action: Action }[]; playerId: string; seed: number }>) => {
  const { id, config, actions, playerId, seed } = e.data;
  try {
    // a card using an expansion's mechanics: its code loads here too, once (wiz-war-pjh.5)
    const ids = new Set([...(config.expansions ?? []), ...packUsesExpansions(config.customCards?.pack)]);
    if (ids.has('malefic-curses')) await (malefic ??= import('@wizwar/engine/src/expansions/malefic.js'));
    if (ids.has('bestial-forces')) await (bestial ??= import('@wizwar/engine/src/expansions/bestial.js'));
    const s = newGame(config);
    for (const a of actions) applyActionMut(s, a);
    const action = chooseAction(s, playerId, { style: 'tactical', seed, budgetMs: 1500 });
    self.postMessage({ id, action });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message });
  }
};

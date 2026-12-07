// AI decisions run here, in a worker_threads pool (aiPool.ts), so a search never blocks the server's event loop
// (wiz-war-x0f.5). The time budget is enforced by chooseAction itself, inside this thread.
import { parentPort } from 'node:worker_threads';
import { chooseAction } from '@wizwar/ai';
import { CARD_DEFS, installCustomCards } from '@wizwar/engine';
import type { AiJob, AiReply } from './aiPool.js';

parentPort!.on('message', (job: AiJob) => {
  const t0 = performance.now();
  let reply: AiReply;
  try {
    // a match with a custom pack: its cards (ids scoped to the match) must be known in this thread too
    const cc = job.state.config.customCards;
    if (cc && !cc.pack.cards.every((c) => CARD_DEFS[c.id])) installCustomCards(cc.pack.cards);
    const action = chooseAction(job.state, job.playerId, { style: job.style, seed: job.seed, budgetMs: job.budgetMs });
    reply = { id: job.id, action, ms: performance.now() - t0 };
  } catch (e) {
    reply = { id: job.id, action: null, ms: performance.now() - t0, error: String((e as Error)?.stack ?? e) };
  }
  parentPort!.postMessage(reply);
});
parentPort!.postMessage({ ready: true });

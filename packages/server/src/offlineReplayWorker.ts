// Offline result replays run here, off the server's event loop (wiz-war-vpct, offlineReplay.ts).
import { parentPort } from 'node:worker_threads';
import { checkOfflineResult } from './offlineResults.js';

parentPort!.on('message', (job: { id: number; body: unknown; matchId: string }) => {
  let result;
  try {
    result = checkOfflineResult(job.body, job.matchId);
  } catch {
    result = { ok: false, status: 400, reason: 'replay_failed' };
  }
  parentPort!.postMessage({ id: job.id, result });
});
parentPort!.postMessage({ ready: true });

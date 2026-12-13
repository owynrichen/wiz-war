// Replays of offline matches (specs/017-offline-play): the host worker keeps each finished match's replay in
// IndexedDB (`replays`), so the end screen and the replay viewer work with no server.
import type { ReplayRecord } from '@wizwar/engine';
import { dbGet } from './db';

export type LocalReplay = ReplayRecord & { mode?: string; savedAt?: number; outdated?: boolean };

/** An offline match's replay, as the server's replay endpoint would send it. */
export async function localReplay(matchId: string): Promise<ReplayRecord | null> {
  const r = await dbGet<LocalReplay>('replays', matchId);
  if (!r) return null;
  const { mode: _m, savedAt: _s, outdated: _o, ...rec } = r;
  return rec;
}

/** Save an offline match's replay as a file (the end screen's Download replay). */
export async function downloadLocalReplay(matchId: string): Promise<void> {
  const rec = await localReplay(matchId);
  if (!rec) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(rec)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `wizwar-replay-${matchId}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

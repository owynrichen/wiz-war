// Shared offline results (specs/017-offline-play, decision 6): replayed by the server before they count.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RULES_VERSION } from '@wizwar/engine';
import { checkOfflineResult } from '../src/offlineResults.js';
import { startServer } from '../src/server.js';

const dir = join(__dirname, 'fixtures', 'golden');
const finished = (JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as { file: string; kind: string; status?: string; truncated?: boolean }[])
  .filter((e) => e.kind === 'match' && e.status === 'finished' && !e.truncated)
  .map((e) => ({ ...JSON.parse(readFileSync(join(dir, e.file), 'utf8')), rulesVersion: RULES_VERSION }));

describe('offline results', () => {
  it('accepts a finished game that replays to a winner, without names or guest ids', () => {
    const rec = finished[0];
    const r = checkOfflineResult(rec, 'off-test');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record.id).toBe('off-test');
    expect(r.record.actions).toHaveLength(rec.actions.length);
    expect(r.record.seats.every((s) => s.kind !== 'human' || (s.guestId === '' && s.name === ''))).toBe(true);
    expect(r.record.settings.name).toBe('offline');
  });
  it('refuses a game from other rules, an unfinished or tampered one, and custom packs', () => {
    const rec = finished[0];
    expect(checkOfflineResult({ ...rec, rulesVersion: RULES_VERSION - 1 }, 'x')).toMatchObject({ ok: false, status: 409 });
    expect(checkOfflineResult({ ...rec, actions: rec.actions.slice(0, 5) }, 'x')).toMatchObject({ ok: false, reason: 'no_winner' });
    expect(checkOfflineResult({ ...rec, actions: [{ playerId: 's0', action: { type: 'move', to: { x: 99, y: 99 } } }, ...rec.actions] }, 'x')).toMatchObject({ ok: false });
    expect(checkOfflineResult({ ...rec, settings: { ...rec.settings, customCards: { code: 'WW-AAAA-AAAA', mode: 'addToDeck' } } }, 'x')).toMatchObject({ ok: false, reason: 'settings' });
    expect(checkOfflineResult({ ...rec, seats: [rec.seats[0]] }, 'x')).toMatchObject({ ok: false, reason: 'seats' });
    expect(checkOfflineResult(null, 'x')).toMatchObject({ ok: false });
  });
  it('records an accepted game in the statistics over HTTP', async () => {
    const recorded: unknown[] = [];
    const srv = await startServer(0, { analytics: { recordMatch: (r: unknown) => (recorded.push(r), true) } as never });
    try {
      const post = (body: unknown) => fetch(`http://localhost:${srv.port}/api/offline/results`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      expect((await post(finished[0])).status).toBe(202);
      expect((await post({ ...finished[0], rulesVersion: 0 })).status).toBe(409);
      expect(recorded).toHaveLength(1);
    } finally {
      await srv.close();
    }
  });
});

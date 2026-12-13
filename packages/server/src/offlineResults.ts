// Finished offline games a player chose to share (specs/017-offline-play, decision 6): uploaded from the outbox when
// the device is back online, checked by replaying them with this server's engine, and added to the gameplay
// statistics only (never listed, never a server match). Names and guest ids are dropped.
import { applyActionMut, newGame, RULES_VERSION, type Action } from '@wizwar/engine';
import { DEFAULT_SETTINGS, fitSchools, matchConfig, sanitizeSettings, STORE_VERSION, validateAction, type MatchSettings, type Seat, type StoredMatch } from '@wizwar/host';

export const MAX_OFFLINE_RESULT_BYTES = 256 * 1024;
const MAX_ACTIONS = 5000;
const STYLES = new Set(['casual', 'tactical', 'competitive']);

export type ResultCheck = { ok: true; record: StoredMatch } | { ok: false; status: 400 | 409; reason: string };

/** A shared offline result as a statistics record, or why it is refused. */
export function checkOfflineResult(body: unknown, id: string, now = Date.now()): ResultCheck {
  const b = body as Partial<StoredMatch> | null;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { ok: false, status: 400, reason: 'not_an_object' };
  if (b.rulesVersion !== RULES_VERSION) return { ok: false, status: 409, reason: 'rules_version' };
  if (b.status !== 'finished' || (typeof b.seed !== 'string' && typeof b.seed !== 'number')) return { ok: false, status: 400, reason: 'not_finished' };
  if (!Array.isArray(b.seats) || b.seats.length < 2 || b.seats.length > 4) return { ok: false, status: 400, reason: 'seats' };
  if (!Array.isArray(b.actions) || b.actions.length > MAX_ACTIONS) return { ok: false, status: 400, reason: 'actions' };
  if (!b.settings || typeof b.settings !== 'object' || (b.settings as MatchSettings).customCards) return { ok: false, status: 400, reason: 'settings' };
  const settings: MatchSettings = fitSchools({ ...DEFAULT_SETTINGS, ...sanitizeSettings(b.settings as Partial<MatchSettings>), name: 'offline' });
  const seats: Seat[] = [];
  for (const s of b.seats as unknown[]) {
    const x = s as { kind?: unknown; style?: unknown };
    if (x?.kind === 'ai' && STYLES.has(String(x.style))) seats.push({ kind: 'ai', style: x.style as 'casual', name: '' });
    else if (x?.kind === 'human') seats.push({ kind: 'human', guestId: '', name: '', connected: false, aiTakeover: false });
    else return { ok: false, status: 400, reason: 'seats' };
  }
  const seed = typeof b.seed === 'string' ? b.seed.slice(0, 64) : b.seed;
  const actions: { playerId: string; action: Action }[] = [];
  try {
    const state = newGame(matchConfig(id, settings, seats, seed));
    for (const a of b.actions as unknown[]) {
      const e = a as { playerId?: unknown; action?: unknown };
      if (typeof e?.playerId !== 'string' || !/^s[0-3]$/.test(e.playerId)) return { ok: false, status: 400, reason: 'action_player' };
      const action = validateAction(e.action) as unknown as Action;
      applyActionMut(state, { playerId: e.playerId, action });
      actions.push({ playerId: e.playerId, action });
    }
    if (!state.winner) return { ok: false, status: 400, reason: 'no_winner' };
  } catch {
    return { ok: false, status: 400, reason: 'replay_failed' };
  }
  const createdAt = typeof b.createdAt === 'number' && b.createdAt > 0 && b.createdAt <= now ? b.createdAt : now;
  return {
    ok: true,
    record: {
      version: STORE_VERSION,
      appVersion: String(b.appVersion ?? 'unknown').slice(0, 64),
      rulesVersion: RULES_VERSION,
      id,
      hostId: '',
      status: 'finished',
      settings,
      seats,
      createdAt,
      updatedAt: now,
      seed,
      actions,
    },
  };
}

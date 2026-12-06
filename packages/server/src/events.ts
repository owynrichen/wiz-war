// Match and connection lifecycle log events (docs/architecture/observability.md#match-and-connection-events).
// Bodies are the event name (no prose to localise); guests appear only as a salted hash, never names or tokens.
import { createHash, randomBytes } from 'node:crypto';
import type { Attributes } from '@opentelemetry/api';
import { log, type Severity } from './telemetry.js';

// per-process salt: hashes correlate one guest within a server run's logs but can't be matched to a guest id
const SALT = randomBytes(16);

/** A short, salted hash of a guest id for `wizwar.guest.hash`. */
export function guestHash(id: string): string {
  return createHash('sha256').update(SALT).update(id).digest('hex').slice(0, 16);
}

export const EVT = {
  connectionOpen: 'wizwar.connection.open',
  connectionAuthenticated: 'wizwar.connection.authenticated',
  connectionReconnect: 'wizwar.connection.reconnect',
  connectionClosed: 'wizwar.connection.closed',
  matchCreated: 'wizwar.match.created',
  matchStarted: 'wizwar.match.started',
  playerJoined: 'wizwar.match.player_joined',
  playerLeft: 'wizwar.match.player_left',
  playerDisconnected: 'wizwar.match.player_disconnected',
  playerReconnected: 'wizwar.match.player_reconnected',
  timedOut: 'wizwar.match.timed_out',
  aiTakeover: 'wizwar.match.ai_takeover',
  matchEnded: 'wizwar.match.ended',
  matchAbandoned: 'wizwar.match.abandoned',
  matchRestored: 'wizwar.match.restored',
  restoreFailed: 'wizwar.match.restore_failed',
  replayDownloaded: 'wizwar.match.replay_downloaded',
  matchError: 'wizwar.match.error',
  problemReport: 'wizwar.problem_report.received',
} as const;

export function event(name: string, attributes: Attributes = {}, severity: Severity = 'INFO') {
  log(severity, name, attributes, name);
}

/** WebSocket close code to a low-cardinality category. */
export function closeCategory(code: number): string {
  switch (code) {
    case 1000:
      return 'normal';
    case 1001:
      return 'going_away';
    case 1005:
      return 'no_status';
    case 1006:
      return 'abnormal';
    case 1008:
      return 'policy';
    case 1009:
      return 'too_big';
    case 1011:
      return 'server_error';
    default:
      return code >= 4000 ? 'application' : 'other';
  }
}

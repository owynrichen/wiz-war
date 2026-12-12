// The match store's record format and interface (moved from packages/server/src/store.ts for the shared match host,
// specs/017-offline-play): the server keeps JSON files, the in-browser host IndexedDB, both in this format.
import { RULES_VERSION } from '@wizwar/engine';
import type { Action, CustomCardsConfig } from '@wizwar/engine';
import type { MatchSettings, Seat } from './matchHost.js';

/** Everything needed to rebuild a match: the engine is deterministic, so config + seed + actions suffice. */
/** Current store format. v2 added appVersion and rulesVersion; v1 records are migrated on read. */
export const STORE_VERSION = 2;

export interface StoredMatch {
  version: 2;
  /** server build that last saved the match ('unknown' for records migrated from v1) */
  appVersion: string;
  /** engine RULES_VERSION that last saved it (1 for records migrated from v1: the version before it was recorded) */
  rulesVersion: number;
  id: string;
  hostId: string;
  status: 'playing' | 'finished';
  settings: MatchSettings;
  seats: Seat[];
  createdAt: number;
  updatedAt: number;
  seed: string | number;
  actions: { playerId: string; action: Action }[];
  /** the match's custom card pack, ids scoped to it (specs/012-card-creator); optional, so older records still load */
  customCards?: CustomCardsConfig;
}

export interface StoredGuest {
  id: string;
  token: string;
  name: string;
  matchId: string | null;
  lastSeen: number;
  /** when the token was issued (rotation, wiz-war-aiv) */
  tokenIssuedAt?: number;
  /** chosen wizard appearance (spec 002) */
  look?: { body: string; hat: string; robe: string; prop: string; chest?: string };
  /** chosen interface language (specs/005) */
  lang?: string;
}

export interface MatchStore {
  saveMatch(m: StoredMatch): void;
  saveGuests(guests: StoredGuest[]): void;
  /** `quarantined`: ids of records set aside because a newer server wrote them (a rollback) */
  load(): { matches: StoredMatch[]; guests: StoredGuest[]; quarantined?: string[] };
}

/** Bring a record of any older store format up to the current one (v1 -> v2). Unknown fields are kept. */
export function migrateStoredMatch(raw: any): StoredMatch {
  if (raw?.version === 1) return { ...raw, version: 2, appVersion: 'unknown', rulesVersion: 1 };
  return raw as StoredMatch;
}

/** A record written by a newer server (store format or rules) that this one must not replay. */
export function isFromNewerVersion(raw: any): boolean {
  return typeof raw?.version !== 'number' || raw.version > STORE_VERSION || (typeof raw.rulesVersion === 'number' && raw.rulesVersion > RULES_VERSION);
}

/** Store that keeps nothing (tests, ephemeral servers). */
export class MemoryStore implements MatchStore {
  matches = new Map<string, StoredMatch>();
  guests: StoredGuest[] = [];
  saveMatch(m: StoredMatch) {
    this.matches.set(m.id, structuredClone(m));
  }
  saveGuests(g: StoredGuest[]) {
    this.guests = structuredClone(g);
  }
  load() {
    return { matches: [...this.matches.values()].map((m) => migrateStoredMatch(structuredClone(m))), guests: structuredClone(this.guests) };
  }
}

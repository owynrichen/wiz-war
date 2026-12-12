import { log } from './telemetry.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isFromNewerVersion, migrateStoredMatch, type MatchStore, type StoredGuest, type StoredMatch } from '@wizwar/host';

export { STORE_VERSION, MemoryStore, isFromNewerVersion, migrateStoredMatch, type MatchStore, type StoredGuest, type StoredMatch } from '@wizwar/host';

const DAY = 86_400_000;

/**
 * JSON files on disk: <dir>/matches/<id>.json and <dir>/guests.json.
 * Writes are atomic (temp file + rename). Finished matches older than
 * `retentionDays` and guests not seen for that long are purged on load. Records from a newer server (after a
 * rollback) are moved to <dir>/matches/quarantine/, never deleted, so rolling forward again can restore them.
 */
export class FileStore implements MatchStore {
  constructor(
    private dir: string,
    private retentionDays = 30,
  ) {
    mkdirSync(join(dir, 'matches'), { recursive: true });
  }

  private write(file: string, data: unknown) {
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, file);
  }

  saveMatch(m: StoredMatch) {
    if (!/^[a-zA-Z0-9-]+$/.test(m.id)) throw new Error('Invalid match id');
    this.write(join(this.dir, 'matches', `${m.id}.json`), m);
  }

  saveGuests(g: StoredGuest[]) {
    this.write(join(this.dir, 'guests.json'), g);
  }

  load() {
    const cutoff = Date.now() - this.retentionDays * DAY;
    const matches: StoredMatch[] = [];
    const quarantined: string[] = [];
    const mdir = join(this.dir, 'matches');
    for (const f of readdirSync(mdir)) {
      if (f === 'quarantine') continue;
      const file = join(mdir, f);
      if (f.endsWith('.tmp')) {
        rmSync(file, { force: true });
        continue;
      }
      if (!f.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        if (isFromNewerVersion(raw)) {
          const qdir = join(mdir, 'quarantine');
          mkdirSync(qdir, { recursive: true });
          renameSync(file, join(qdir, f));
          quarantined.push(String(raw?.id ?? f));
          log('WARN', 'Quarantined a match saved by a newer server version', { 'file.path': file, 'wizwar.store.version': raw?.version, 'wizwar.rules.version': raw?.rulesVersion });
          continue;
        }
        const m = migrateStoredMatch(raw);
        if (m.status === 'finished' && m.updatedAt < cutoff) {
          rmSync(file, { force: true });
          continue;
        }
        matches.push(m);
      } catch {
        // keep unreadable files for inspection but skip them
        log('WARN', `Skipping unreadable match file (modified ${statSync(file).mtime.toISOString()})`, { 'file.path': file });
      }
    }
    const gfile = join(this.dir, 'guests.json');
    let guests: StoredGuest[] = [];
    if (existsSync(gfile)) {
      try {
        guests = JSON.parse(readFileSync(gfile, 'utf8'));
      } catch {
        guests = [];
      }
    }
    const live = new Set(matches.map((m) => m.id));
    guests = guests.map((g) => (g.matchId && !live.has(g.matchId) ? { ...g, matchId: null } : g)).filter((g) => g.lastSeen >= cutoff || (g.matchId && live.has(g.matchId)));
    return { matches, guests, quarantined };
  }
}

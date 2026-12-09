// Client settings from released versions (wiz-war-czh.28): each sample in fixtures/settings is the localStorage a
// release saved (tools/settings-samples.ts), loaded by today's client: the player's values survive, the v1 -> v3
// migrations apply, every setting is valid, and the migrated form is saved back at the current version.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AMBIENCE_DEFAULT, createSettingsStore, defaults, MUSIC_DEFAULT, SETTINGS, SETTINGS_VERSION, STORAGE_KEY, type SettingKey, type Storage } from '../src/settings';

const dir = join(__dirname, 'fixtures/settings');
const samples = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ name: f.replace(/\.json$/, ''), ...(JSON.parse(readFileSync(join(dir, f), 'utf8')) as { ref: string; storage: Record<string, string> }) }));

function memory(init: Record<string, string>): Storage & { map: Map<string, string> } {
  const map = new Map(Object.entries(init));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe('client settings saved by released versions', () => {
  it('has a sample of every settings version up to the current one', () => {
    const versions = new Set(samples.map((s) => (s.storage[STORAGE_KEY] ? JSON.parse(s.storage[STORAGE_KEY]).v : 0)));
    for (let v = 0; v <= SETTINGS_VERSION; v++) expect(versions.has(v), `a v${v} sample`).toBe(true);
  });

  for (const sample of samples)
    it(`loads ${sample.name} (${sample.ref})`, () => {
      const storage = memory(sample.storage);
      const s = createSettingsStore(storage);
      const blob = sample.storage[STORAGE_KEY] ? (JSON.parse(sample.storage[STORAGE_KEY]) as { v: number; values: Record<string, unknown> }) : null;
      const v = blob?.v ?? 0;
      // every setting is one the current client accepts
      for (const k of Object.keys(defaults()) as SettingKey[]) expect(SETTINGS[k].check(s.saved(k)), k).toEqual(s.saved(k));
      // the player's own choices survive
      expect(s.get('graphics.table')).toBe('walnut');
      expect(s.get('accessibility.reduceMotion')).toBe(true);
      if (blob && 'graphics.quality' in blob.values) expect(s.get('graphics.quality')).toBe('low');
      if (blob && 'audio.sfx' in blob.values) expect(s.get('audio.sfx')).toBe(0.5);
      // v2: players from before the guide picker keep the Star sage
      expect(s.get('gameplay.guide')).toBe('guide');
      // v3: volumes left at the old default of 1 move to the new defaults
      if (v < 3) {
        expect(s.get('audio.ambience')).toBe(AMBIENCE_DEFAULT);
        expect(s.get('audio.music')).toBe(MUSIC_DEFAULT);
      }
      if (v === 0) {
        expect(s.get('language.locale')).toBe('fr');
        expect(s.get('privacy.telemetry')).toBe(false);
        expect([...storage.map.keys()].filter((k) => k !== STORAGE_KEY)).toEqual([]);
      }
      // saved back at the current version, and loading that again changes nothing
      const saved = JSON.parse(storage.map.get(STORAGE_KEY)!) as { v: number; values: Record<string, unknown> };
      expect(saved.v).toBe(SETTINGS_VERSION);
      const again = createSettingsStore(memory({ [STORAGE_KEY]: storage.map.get(STORAGE_KEY)! }));
      for (const k of Object.keys(defaults()) as SettingKey[]) expect(again.saved(k), k).toEqual(s.saved(k));
    });
});

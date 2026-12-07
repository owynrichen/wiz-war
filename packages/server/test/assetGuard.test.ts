import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs tool module without types
import * as g from '../../../tools/asset-guard.mjs';

const root = join(__dirname, '../../..');

describe('asset import safety (tools/asset-guard.mjs, wiz-war-czh.13)', () => {
  it('reproduces the voice import that deleted 140 files: refused without --allow-delete', () => {
    // 140 voiced tutorial files in the folder, and an import whose source folder had none of them
    const existing = Array.from({ length: 70 }, (_, i) => [`tutorial.basic.s${i}.say-abc12${i % 10}.webm`, `tutorial.basic.s${i}.say-abc12${i % 10}.m4a`]).flat();
    const removed = g.setDeletions(existing, (f: string) => f.startsWith('tutorial.'), []);
    expect(removed).toHaveLength(140);
    expect(() => g.guardDeletions('voice-gen import', removed, false)).toThrow(/would delete 140[\s\S]*--allow-delete/);
    expect(() => g.guardDeletions('voice-gen import', removed, true)).not.toThrow();
  });

  it('lets an import replace its own files and leaves other sets alone', () => {
    const existing = ['tutorial.a-1.webm', 'tutorial.menuTour.b-2.webm'];
    expect(g.setDeletions(existing, (f: string) => !f.includes('menuTour'), ['tutorial.a-1.webm'])).toEqual([]);
    expect(() => g.guardDeletions('x', [], false)).not.toThrow();
  });

  it('flags dropped manifest entries and deleted files of approved assets', () => {
    const base = {
      entries: [
        { kind: 'audio', id: 'a', status: 'approved', audio: 'assets/audio/a.webm' },
        { kind: 'card', id: 'b', status: 'in-review', image: null },
      ],
    };
    expect(g.removedApproved(base, { entries: [] }, [])).toEqual(['manifest entry audio:a']);
    expect(g.removedApproved(base, base, ['assets/audio/a.webm'])).toEqual(['file assets/audio/a.webm']);
    expect(g.removedApproved(base, { entries: [base.entries[0]] }, [])).toEqual([]);
  });

  it('accepts the asset-delete label or an Asset-Delete trailer', () => {
    expect(g.hasOverride('full-e2e,asset-delete', [])).toBe(true);
    expect(g.hasOverride('', ['fix: x\n\nAsset-Delete: old voice retired'])).toBe(true);
    expect(g.hasOverride('', ['fix: x\n\nAsset-Delete:'])).toBe(false);
  });

  it('every voiced line in data/audio/voice-lines.json has its files', () => {
    const lookup = JSON.parse(readFileSync(join(root, 'data/audio/voice-lines.json'), 'utf8'));
    const missing: string[] = [];
    for (const guides of Object.values(lookup.lines) as Record<string, Record<string, { files: Record<string, string>; lipsync: string }>>[])
      for (const lines of Object.values(guides)) for (const l of Object.values(lines)) for (const p of [...Object.values(l.files), l.lipsync]) if (!existsSync(join(root, p))) missing.push(p);
    expect(missing).toEqual([]);
  });
});

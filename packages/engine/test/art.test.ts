import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, SECTORS } from '../src/data.js';
import { ART_MANIFEST, artFor, artReleaseProblems, type ArtManifest } from '../src/art.js';

const ROOT = join(__dirname, '../../..');

describe('art manifest', () => {
  it('covers every card and sector board, with existing images', () => {
    for (const c of ALL_CARDS) expect(artFor('card', c.id), c.id).toBeDefined();
    for (const s of SECTORS) expect(artFor('board', s.id), s.id).toBeDefined();
    for (const e of ART_MANIFEST.entries) if (e.image) expect(existsSync(join(ROOT, e.image)), e.image).toBe(true);
    const keys = ART_MANIFEST.entries.map((e) => `${e.kind}:${e.id}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('flags scanned and unapproved art for release', () => {
    const m: ArtManifest = {
      version: 1,
      entries: [
        { id: 'a', kind: 'card', image: 'x.png', source: 'scan', status: 'placeholder', approval: null },
        { id: 'b', kind: 'card', image: 'y.png', source: 'original', status: 'in-review', approval: null },
        { id: 'c', kind: 'token', image: 'z.svg', source: 'original', status: 'approved', approval: { by: 'Art lead', date: '2026-11-08', checklist: 'v1' } },
      ],
    };
    expect(artReleaseProblems(m)).toEqual(['card:a still uses a scanned image', 'card:b is not approved']);
    expect(artReleaseProblems().length).toBe(ART_MANIFEST.entries.length); // nothing approved yet
  });

  it('has a model entry for every item card and trap card (wiz-war-8ew.13)', () => {
    const slug = (id: string) => id.replace(/^(cantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy)-/, '');
    const items = ALL_CARDS.filter((c) => c.type === 'item');
    expect(items.length).toBeGreaterThan(10);
    for (const c of items) expect(artFor('model', `item-${slug(c.id)}`), c.id).toBeDefined();
    expect(artFor('model', 'trap-booby-trap')).toBeDefined();
    for (const id of ['trap', 'dropped-item', 'treasure']) expect(artFor('model', id), id).toBeDefined();
  });

  it('lists every 3D model and gates release on approved, real models (FR-004)', () => {
    for (const id of ['wizard', 'form-golem', 'treasure', 'trap', 'stone-block', 'wall', 'column', 'door', 'portal', 'table', 'die']) expect(artFor('model', id), id).toBeDefined();
    const approval = { by: 'Art lead', date: '2026-11-11', checklist: 'v1' };
    const m: ArtManifest = {
      version: 1,
      entries: [
        { id: 'wizard', kind: 'model', image: null, model: null, source: 'procedural', status: 'approved', approval },
        { id: 'treasure', kind: 'model', image: null, model: 'assets/models/treasure.glb', source: 'original', status: 'in-review', approval: null },
        { id: 'trap', kind: 'model', image: null, model: 'assets/models/trap.glb', source: 'original', status: 'approved', approval },
      ],
    };
    expect(artReleaseProblems(m)).toEqual(['model:wizard still uses a procedural stand-in', 'model:treasure is not approved']);
  });
});

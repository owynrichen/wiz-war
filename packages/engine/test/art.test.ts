import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, SECTORS } from '../src/data.js';
import { addArt, ART_MANIFEST, artFor, artReleaseProblems, artUrl, assetUrl, sourceArt, type ArtEntry, type ArtManifest } from '../src/art.js';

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
    // only approved, original art (with a real model, for models) is release-ready
    const ready = ART_MANIFEST.entries.filter((e) => e.source === 'original' && e.status === 'approved' && e.approval && (e.kind !== 'model' || e.model));
    const derived = ART_MANIFEST.entries.filter((e) => e.kind === 'token' && e.from);
    expect(artReleaseProblems().length).toBe(ART_MANIFEST.entries.length - derived.length - ready.length);
    expect(ready.map((e) => e.id)).toEqual(expect.arrayContaining(['wall', 'wall-cracked', 'wall-broken']));
  });

  it('treats a token drawn from a model as that model (wiz-war-8ew.31)', () => {
    const model: ArtEntry = {
      id: 'door',
      kind: 'model',
      image: null,
      model: 'assets/models/door.glb',
      source: 'original',
      status: 'approved',
      approval: { by: 'Art lead', date: '2026-11-22', checklist: 'v1' },
    };
    const token: ArtEntry = { id: 'sealed-door', kind: 'token', image: null, source: 'procedural', status: 'placeholder', approval: null, from: 'door' };
    const m: ArtManifest = { version: 1, entries: [model, token] };
    expect(sourceArt(token, m)).toBe(model);
    expect(artReleaseProblems(m)).toEqual([]);
    // a placeholder model still blocks release, once, under its own name
    const stand: ArtManifest = { version: 1, entries: [{ ...model, model: null, source: 'procedural', status: 'placeholder', approval: null }, token] };
    expect(artReleaseProblems(stand)).toEqual(['model:door still uses a procedural stand-in']);
    // modelled pieces have no token entry of their own (wiz-war-3ku); only the unmodelled tokens are separate art
    const tokens = ART_MANIFEST.entries.filter((e) => e.kind === 'token');
    for (const t of tokens.filter((e) => e.from)) expect(artFor('model', t.from!), t.id).toBeDefined();
    expect(
      tokens
        .filter((e) => !e.from)
        .map((e) => e.id)
        .sort(),
    ).toEqual(['card-back', 'crack', 'dust-cloud', 'energy-token', 'stun', 'wall-of-fire']);
  });

  it('tags art URLs with their content hash, so updated files bypass caches', () => {
    const e = (x: Partial<ArtEntry>): ArtEntry => ({ id: 'x', kind: 'model', image: null, source: 'original', status: 'approved', approval: null, ...x });
    expect(artUrl('assets/models/wall.glb', e({ model: 'assets/models/wall.glb', rev: 'abc123' }))).toBe('/assets/models/wall.glb?v=abc123');
    expect(artUrl('assets/boards/red front.png')).toBe('/assets/boards/red%20front.png');
    expect(artUrl('assets/cards/a.png', e({ kind: 'card', image: 'assets/cards/a.png' }))).toBe('/assets/cards/a.png');
    // never another file's hash (a fallback path)
    expect(artUrl('assets/cards/b.png', e({ kind: 'card', image: 'assets/cards/a.png', rev: 'abc123' }))).toBe('/assets/cards/b.png');
    // every tracked model carries a hash
    for (const m of ART_MANIFEST.entries.filter((x) => x.model)) expect(m.rev, m.id).toMatch(/^[0-9a-f]{10}$/);
  });

  it('has a model entry for every item card and trap card (wiz-war-8ew.13)', () => {
    const slug = (id: string) => id.replace(/^(cantrip|blackcantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy)-/, '');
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

describe('addArt (wiz-war-czh.29)', () => {
  it('adds new entries to the lookups and keeps the ones already there', () => {
    const before = ART_MANIFEST.entries.length;
    const title = artFor('ui', 'title');
    addArt([
      { id: 'czh29-test', kind: 'fx', image: 'assets/fx/czh29-test.webp', source: 'original', status: 'in-review', approval: null, rev: 'abc123' },
      { id: 'title', kind: 'ui', image: 'elsewhere.webp', source: 'original', status: 'in-review', approval: null },
    ]);
    expect(ART_MANIFEST.entries.length).toBe(before + 1);
    expect(artFor('fx', 'czh29-test')?.rev).toBe('abc123');
    expect(assetUrl('assets/fx/czh29-test.webp')).toBe('/assets/fx/czh29-test.webp?v=abc123');
    expect(artFor('ui', 'title')).toBe(title);
    ART_MANIFEST.entries.pop();
  });
});

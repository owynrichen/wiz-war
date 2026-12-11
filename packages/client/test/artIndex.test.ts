import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ART_MANIFEST, artUrl, assetUrl, type ArtEntry, type ArtManifest } from '@wizwar/engine';
import { artManifestView, viewForImport } from '../src/artManifestView';

// wiz-war-czh.29: the client bundles views of the art manifest, never the whole file
const full = JSON.parse(readFileSync(new URL('../../../data/art/manifest.json', import.meta.url), 'utf8')) as ArtManifest;
const menu = artManifestView(full, 'menu');
const game = artManifestView(full, 'game');
const key = (e: ArtEntry) => `${e.kind}:${e.id}`;
const path = (e: ArtEntry) => e.model ?? e.audio ?? e.image;

describe('art manifest views', () => {
  it('the menu and game index split the entries with a file (and every model) between them', () => {
    const menuKeys = new Set(menu.entries.map(key));
    expect(game.entries.filter((e) => menuKeys.has(key(e)))).toEqual([]);
    const indexed = [...menu.entries, ...game.entries].map(key).sort();
    const wanted = full.entries
      .filter((e) => e.kind === 'model' || path(e) || e.from)
      .map(key)
      .sort();
    expect(indexed).toEqual(wanted);
    expect(menu.entries.every((e) => e.kind === 'ui' || (e.kind === 'audio' && !e.id.startsWith('voice-')))).toBe(true);
  });

  it('keeps every field the game reads, so URLs and their ?v= revs are the same as from the full manifest', () => {
    const byKey = new Map(full.entries.map((e) => [key(e), e]));
    for (const e of [...menu.entries, ...game.entries]) {
      const f = byKey.get(key(e))!;
      for (const k of ['image', 'model', 'audio', 'rev', 'from'] as const) expect(e[k] ?? null, `${key(e)} ${k}`).toEqual(f[k] ?? null);
      for (const p of [f.image, f.model].filter((x): x is string => !!x)) expect(artUrl(p, e)).toBe(artUrl(p, f));
    }
    expect(game.entries.some((e) => e.rev && artUrl(path(e)!, e).includes(`?v=${e.rev}`))).toBe(true);
  });

  it('the Library gets every entry, without review notes or licences; the worker gets none', () => {
    const lib = artManifestView(full, 'library');
    expect(lib.entries.map(key)).toEqual(full.entries.map(key));
    expect(lib.entries.some((e) => e.licence || e.approval?.checklist || e.approval?.notes)).toBe(false);
    expect(lib.entries.map((e) => e.approval?.date ?? null)).toEqual(full.entries.map((e) => e.approval?.date ?? null));
    expect(artManifestView(full, 'worker').entries).toEqual([]);
    expect([viewForImport(undefined, false), viewForImport('game', false), viewForImport('library', false), viewForImport('library', true)]).toEqual(['menu', 'game', 'library', 'worker']);
  });

  it('assetUrl tags every file with its entry rev, as from the full manifest', () => {
    for (const e of full.entries.filter((x) => x.rev && path(x))) expect(assetUrl(path(e)!)).toBe(`${encodeURI(`/${path(e)}`)}?v=${e.rev}`);
    expect(ART_MANIFEST.entries.length).toBe(full.entries.length);
  });
});

describe('art lookups in the client', () => {
  // the first screen has only the menu's art: everything else must import its lookups through gameArt.ts, which adds
  // the game's index (or artLibrary.ts, the Library's full manifest)
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []));
  const src = new URL('../src/', import.meta.url).pathname;
  const MENU_ONLY = new Set(['ui/Title.tsx']);
  it('no module reads artFor, sourceArt or ART_MANIFEST straight from the engine', () => {
    const bad = files(src)
      .map((f) => [f.slice(src.length), readFileSync(f, 'utf8')] as const)
      .filter(([f]) => f !== 'gameArt.ts' && f !== 'artLibrary.ts' && !MENU_ONLY.has(f))
      .filter(([, code]) => [...code.matchAll(/import \{([^}]*)\} from '@wizwar\/engine(?:\/src\/art\.js)?'/g)].some((m) => /\b(artFor|sourceArt|ART_MANIFEST)\b/.test(m[1])))
      .map(([f]) => f);
    expect(bad).toEqual([]);
  });
});

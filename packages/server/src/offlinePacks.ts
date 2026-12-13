// Offline packs (specs/017-offline-play, docs/architecture/offline.md#offline-packs): the art, audio and models a
// device downloads to play without a network, grouped so a phone can take only what it needs. Built once from the
// assets folder and the art manifest; URLs are tagged the way the client asks for them (assetUrl), so a downloaded
// file answers the client's own request.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { assetUrl, EXPANSION_IDS } from '@wizwar/engine';

export type PackId = 'core' | 'voices' | 'music' | (typeof EXPANSION_IDS)[number];

export interface PackFile {
  url: string;
  bytes: number;
  /** a sound's format: the client downloads only the one its browser plays (audio/engine.ts FORMATS) */
  format?: 'webm' | 'm4a';
}

export interface OfflinePack {
  id: PackId;
  /** total of every file (both sound formats) */
  bytes: number;
  files: PackFile[];
}

export interface OfflinePacks {
  /** the release the packs belong to (the server's version): a pack from another release is out of date */
  release: string;
  packs: OfflinePack[];
}

function walk(dir: string): string[] {
  let out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out = out.concat(walk(p));
    else if (st.isFile()) out.push(p);
  }
  return out;
}

/** Card illustrations only expansion cards use, by expansion. */
function expansionArt(dataDir: string): Map<string, string> {
  const of = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as { illustration?: string; expansion?: string }[];
  const dirFiles = (d: string) =>
    readdirSync(d)
      .filter((f) => f.endsWith('.json'))
      .map((f) => join(d, f));
  // the file's name is the illustration key as a slug (packages/client/src/cardRender.ts illustrationSlug)
  const slug = (k?: string) =>
    (k ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  const base = new Set(dirFiles(join(dataDir, 'cards', 'schools')).flatMap((f) => of(f).map((c) => slug(c.illustration))));
  const out = new Map<string, string>();
  for (const f of dirFiles(join(dataDir, 'cards', 'expansions')))
    for (const c of of(f)) if (c.illustration && c.expansion && !base.has(slug(c.illustration))) out.set(slug(c.illustration), c.expansion);
  return out;
}

/** Which pack a repo-relative asset path belongs to. */
function packOf(path: string, expArt: Map<string, string>): PackId {
  if (path.startsWith('assets/audio/voice/')) return 'voices';
  if (/^assets\/audio\/music-/.test(path)) return 'music';
  const ill = /^assets\/cards\/illustrations\/(.+)\.[a-z0-9]+$/.exec(path);
  const exp = ill ? expArt.get(ill[1]) : undefined;
  return (exp as PackId | undefined) ?? 'core';
}

const SERVED = /\.(webp|png|jpg|svg|glb|webm|m4a|json)$/;

/** Every pack from `assetsDir` (the repo's or the image's `assets/`) and `dataDir` (`data/`). */
export function buildOfflinePacks(assetsDir: string, dataDir: string, release: string): OfflinePacks {
  const expArt = expansionArt(dataDir);
  const packs = new Map<PackId, OfflinePack>((['core', ...EXPANSION_IDS, 'music', 'voices'] as PackId[]).map((id) => [id, { id, bytes: 0, files: [] }]));
  for (const file of walk(assetsDir).sort()) {
    const path = `assets/${relative(assetsDir, file).split(sep).join('/')}`;
    if (!SERVED.test(path)) continue;
    const bytes = statSync(file).size;
    const ext = /\.(webm|m4a)$/.exec(path)?.[1] as PackFile['format'];
    const pack = packs.get(packOf(path, expArt))!;
    pack.files.push({ url: assetUrl(path), bytes, ...(ext ? { format: ext } : {}) });
    pack.bytes += bytes;
  }
  return { release, packs: [...packs.values()].filter((p) => p.files.length) };
}

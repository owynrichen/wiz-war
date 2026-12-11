// The full art manifest for the Library and the rules (wiz-war-czh.29): its own lazy chunk (art-library). The rest
// of the client reads the minimal asset index the build makes of the same file (vite.config.ts artManifestIndex).
import manifest from '../../../data/art/manifest.json?library';
import { sourceArt as engineSourceArt, type ArtEntry, type ArtManifest } from '@wizwar/engine';

export const LIBRARY_ART = manifest as ArtManifest;

const byKey = new Map(LIBRARY_ART.entries.map((e) => [`${e.kind}:${e.id}`, e]));

export function artFor(kind: ArtEntry['kind'], id: string): ArtEntry | undefined {
  return byKey.get(`${kind}:${id}`);
}

export const sourceArt = (e: ArtEntry): ArtEntry => engineSourceArt(e, LIBRARY_ART);

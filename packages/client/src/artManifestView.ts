// What of data/art/manifest.json each bundle gets (wiz-war-czh.29): the full file grows with every asset, so it is
// never bundled whole (vite.config.ts applies these at build time; the server and tools read the full file).
import type { ArtEntry, ArtManifest } from '@wizwar/engine';

/**
 * - `menu`: the first screen's asset index (engine-core): the ui art and the audio but the voice lines.
 * - `game`: the rest of the index (`manifest.json?game`, the lazy art-index chunk: gameArt.ts).
 * - `library`: every entry for the Library and rules (`manifest.json?library`, the lazy art-library chunk), without an
 *   approval's review checklist or notes, or a licence (the credits page has its own data).
 * - `worker`: nothing (the sandbox worker reads no art).
 *
 * The index has the entries with a file (and every model id, for the model plans), with only the fields the game
 * reads: id, kind, image, model, audio, from and rev (the `?v=` cache buster).
 */
export type ArtManifestView = 'menu' | 'game' | 'library' | 'worker';

const onMenu = (e: ArtEntry) => e.kind === 'ui' || (e.kind === 'audio' && !e.id.startsWith('voice-'));

export function artManifestView(manifest: ArtManifest, view: ArtManifestView): ArtManifest {
  if (view === 'worker') return { version: manifest.version, entries: [] };
  if (view === 'library')
    return {
      version: manifest.version,
      entries: manifest.entries.map(({ licence: _licence, ...e }) => (e.approval ? { ...e, approval: { by: e.approval.by, date: e.approval.date } as ArtEntry['approval'] } : e)),
    };
  const entries = manifest.entries
    .filter((e) => (view === 'game') !== onMenu(e))
    .filter((e) => e.kind === 'model' || e.image || e.model || e.audio || e.from)
    .map(({ id, kind, image, model, audio, rev, from }) => ({ id, kind, ...(image && { image }), ...(model && { model }), ...(audio && { audio }), ...(rev && { rev }), ...(from && { from }) }));
  return { version: manifest.version, entries: entries as ArtEntry[] };
}

/** The view a bundled import of the manifest gets: by its query (`?game`, `?library`), or the worker's. */
export function viewForImport(query: string | undefined, worker: boolean): ArtManifestView {
  return worker ? 'worker' : query === 'game' ? 'game' : query === 'library' ? 'library' : 'menu';
}

import manifestJson from '../../../data/art/manifest.json';

/** Where an image comes from. Only `original` art may ship in a public release. */
export type ArtSource = 'scan' | 'procedural' | 'original';

export interface ArtApproval {
  by: string;
  date: string; // ISO date
  checklist: string; // reference to the art review checklist used
  notes?: string;
}

export interface ArtEntry {
  /** card definition id, sector id, token kind, or 3D model id */
  id: string;
  kind: 'card' | 'board' | 'token' | 'model';
  /** image path relative to the repo root (served under /assets), or null when drawn procedurally */
  image: string | null;
  /** 3D models only: glTF binary relative to the repo root (assets/models/*.glb), or null to use the stand-in */
  model?: string | null;
  source: ArtSource;
  status: 'placeholder' | 'in-review' | 'approved';
  approval: ArtApproval | null;
  /** short hash of the file's contents (model, else image), written by tools/art-manifest.ts; busts caches */
  rev?: string;
}

export interface ArtManifest {
  version: 1;
  entries: ArtEntry[];
}

export const ART_MANIFEST = manifestJson as ArtManifest;

const byKey = new Map(ART_MANIFEST.entries.map((e) => [`${e.kind}:${e.id}`, e]));

export function artFor(kind: ArtEntry['kind'], id: string): ArtEntry | undefined {
  return byKey.get(`${kind}:${id}`);
}

/**
 * Served URL of an art file (repo-relative path), tagged with the entry's content hash so an updated file
 * gets a new URL and is never served stale from a cache.
 */
export function artUrl(path: string, entry?: ArtEntry): string {
  const url = encodeURI(`/${path}`);
  return entry?.rev && path === (entry.model ?? entry.image) ? `${url}?v=${entry.rev}` : url;
}

/** Problems that block a public release: scanned or unapproved art. */
export function artReleaseProblems(m: ArtManifest = ART_MANIFEST): string[] {
  const out: string[] = [];
  for (const e of m.entries) {
    if (e.source === 'scan') out.push(`${e.kind}:${e.id} still uses a scanned image`);
    else if (e.kind === 'model' && !e.model) out.push(`${e.kind}:${e.id} still uses a procedural stand-in`);
    else if (e.status !== 'approved' || !e.approval) out.push(`${e.kind}:${e.id} is not approved`);
  }
  return out;
}

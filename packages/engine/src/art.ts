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
  kind: 'card' | 'board' | 'token' | 'model' | 'fx' | 'illustration' | 'ui' | 'audio';
  /** image path relative to the repo root (served under /assets), or null when drawn procedurally */
  image: string | null;
  /** 3D models only: glTF binary relative to the repo root (assets/models/*.glb), or null to use the stand-in */
  model?: string | null;
  source: ArtSource;
  status: 'placeholder' | 'in-review' | 'approved';
  approval: ArtApproval | null;
  /** short hash of the file's contents (model, else image), written by tools/art-manifest.ts; busts caches */
  /** audio only (wiz-war-nzy.1): the preferred file of a sprite sheet or music track (data/audio/sounds.json) */
  audio?: string | null;
  /** audio only: the licence the sound is used under */
  licence?: string;
  rev?: string;
  /** tokens only: the 3D model this token is drawn from. The 2D view renders the model top-down, so the
   * token is not separate art: its status and approval are the model's (wiz-war-8ew.31). */
  from?: string;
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

/** The art that actually stands for an entry: a token drawn from a model is that model's entry. */
export function sourceArt(e: ArtEntry, m: ArtManifest = ART_MANIFEST): ArtEntry {
  return e.kind === 'token' && e.from ? (m.entries.find((x) => x.kind === 'model' && x.id === e.from) ?? e) : e;
}

/**
 * Served URL of an art file (repo-relative path), tagged with the entry's content hash so an updated file
 * gets a new URL and is never served stale from a cache.
 */
export function artUrl(path: string, entry?: ArtEntry): string {
  const url = encodeURI(`/${path}`);
  return entry?.rev && path === (entry.model ?? entry.image) ? `${url}?v=${entry.rev}` : url;
}

const stem = (p: string) => p.replace(/\.[^./]+$/, '');
const revByStem = new Map(ART_MANIFEST.entries.flatMap((e) => (e.rev && (e.model ?? e.audio ?? e.image) ? [[stem((e.model ?? e.audio ?? e.image)!), e.rev] as const] : [])));

/**
 * Adds entries to the manifest's lookups (an entry already there is kept). The client's first screen bundles only the
 * menu's art (ui and audio); the game's chunks add the rest when they load (packages/client/src/gameArt.ts,
 * wiz-war-czh.29).
 */
export function addArt(entries: readonly ArtEntry[]): void {
  for (const e of entries) {
    const key = `${e.kind}:${e.id}`;
    if (byKey.has(key)) continue;
    byKey.set(key, e);
    ART_MANIFEST.entries.push(e);
    const path = e.model ?? e.audio ?? e.image;
    if (e.rev && path) revByStem.set(stem(path), e.rev);
  }
}

/**
 * Served URL of any art file by path, tagged with its manifest entry's content hash when it has one. Matches by name
 * without the extension, so every format of a sound (webm, m4a) shares its entry's rev.
 */
export function assetUrl(path: string): string {
  const rev = revByStem.get(stem(path));
  return rev ? `${encodeURI(`/${path}`)}?v=${rev}` : encodeURI(`/${path}`);
}

/** Problems that block a public release: scanned or unapproved art. */
export function artReleaseProblems(m: ArtManifest = ART_MANIFEST): string[] {
  const out: string[] = [];
  for (const e of m.entries) {
    // a token drawn from a model ships when its model does; the model's own entry reports its problems
    if (e.kind === 'token' && e.from) continue;
    if (e.source === 'scan') out.push(`${e.kind}:${e.id} still uses a scanned image`);
    else if (e.kind === 'model' && !e.model) out.push(`${e.kind}:${e.id} still uses a procedural stand-in`);
    else if (e.status !== 'approved' || !e.approval) out.push(`${e.kind}:${e.id} is not approved`);
  }
  return out;
}

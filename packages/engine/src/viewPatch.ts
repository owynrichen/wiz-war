/**
 * `state` message patches (wiz-war-i3m6, protocol 5): after a full view, the server sends each client only what
 * changed in its view since the last one it sent, as a list of operations on paths into the view. The log, which
 * only grows, goes as appended entries; a field that is gone is deleted. Both sides are this module, so the online
 * server and the in-browser host (packages/host) produce the same patches, and the client applies them.
 */

export type PathKey = string | number;
/**
 * [path, value]: set; [path]: delete the key; [path, items, 'a']: append to the array; [path, length, 't']: cut the
 * array to this length.
 */
export type PatchOp = [PathKey[], unknown] | [PathKey[]] | [PathKey[], unknown[], 'a'] | [PathKey[], number, 't'];
export type ViewPatch = PatchOp[];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** JSON drops undefined fields: they count as absent. */
const has = (o: Record<string, unknown>, k: string) => o[k] !== undefined;

/** An array whose element-by-element patch would be longer than this many ops is sent whole if that's smaller. */
const ARRAY_OPS_CHECK = 6;

function diff(a: unknown, b: unknown, path: PathKey[], ops: PatchOp[]): void {
  if (a === b) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    const sub: PatchOp[] = [];
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) diff(a[i], b[i], [...path, i], sub);
    if (b.length > a.length) sub.push([path, b.slice(a.length), 'a']);
    else if (b.length < a.length) sub.push([path, b.length, 't']);
    if (sub.length > ARRAY_OPS_CHECK && JSON.stringify(sub).length > JSON.stringify(b).length) ops.push([path, b]);
    else ops.push(...sub);
    return;
  }
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) if (has(a, k) && !has(b, k)) ops.push([[...path, k]]);
    for (const k of Object.keys(b)) {
      if (!has(b, k)) continue;
      if (!has(a, k)) ops.push([[...path, k], b[k]]);
      else diff(a[k], b[k], [...path, k], ops);
    }
    return;
  }
  // numbers, strings, booleans, null, or a change of kind
  if (a !== b) ops.push([path, b]);
}

/** The operations that turn view `a` into view `b` (both plain JSON), or null when nothing changed. */
export function diffView(a: unknown, b: unknown): ViewPatch | null {
  const ops: PatchOp[] = [];
  diff(a, b, [], ops);
  return ops.length ? ops : null;
}

/**
 * `base` with `patch` applied, copy-on-write: only the objects and arrays along each changed path are copied, the rest
 * is shared with `base`, which is never modified. Throws on a path that doesn't fit (the client then asks for a full
 * view).
 */
export function applyViewPatch<T>(base: T, patch: ViewPatch): T {
  const copied = new Set<unknown>();
  const own = <V extends object>(v: V): V => {
    if (copied.has(v)) return v;
    const c = (Array.isArray(v) ? [...v] : { ...v }) as V;
    copied.add(c);
    return c;
  };
  if (!base || typeof base !== 'object') throw new Error('patch: no base');
  // the root sits in a holder, so a path of [] (the whole list, for the actions) works like any other
  const holder: Record<PathKey, unknown> = { r: base };
  for (const op of patch) {
    const path = ['r', ...op[0]];
    // copy each container on the way down, so the parent points at its copy
    let at = holder;
    for (let i = 0; i < path.length - 1; i++) {
      const next = at[path[i]];
      if (!next || typeof next !== 'object') throw new Error(`patch: no ${path.slice(1, i + 1).join('.')}`);
      at = at[path[i]] = own(next) as Record<PathKey, unknown>;
    }
    const last = path[path.length - 1];
    if (op.length === 1) delete at[last];
    else if (op.length === 2) at[last] = op[1];
    else {
      const arr = at[last];
      if (!Array.isArray(arr)) throw new Error(`patch: ${op[0].join('.')} is not an array`);
      const copy = own(arr);
      at[last] = copy;
      if (op[2] === 'a') copy.push(...(op[1] as unknown[]));
      else copy.length = op[1] as number;
    }
  }
  const root = holder.r;
  return root as T;
}

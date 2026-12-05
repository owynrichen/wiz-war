// glTF decoding off the main thread (wiz-war-cio). Every model is meshopt-compressed; three's MeshoptDecoder decodes
// on the main thread unless given workers, and its own workers come from blob: URLs, which the CSP refuses. This
// decoder hands each buffer to a small pool of bundled module workers (same origin), and falls back to the main
// thread where workers aren't available. Pass `extendGltf` as useGLTF's fourth argument (with meshopt off, so drei
// doesn't put its own decoder back).
import type { GLTFLoader } from 'three-stdlib';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const POOL = 2;
let workers: Worker[] | null = null;
let next = 0;
let ids = 0;
const pending = new Map<number, { ok: (b: Uint8Array) => void; fail: (e: Error) => void }>();

function pool(): Worker[] | null {
  if (workers) return workers;
  if (typeof Worker === 'undefined') return null;
  try {
    workers = Array.from({ length: POOL }, () => {
      const w = new Worker(new URL('./meshopt.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ id: number; out?: Uint8Array; error?: string }>) => {
        const p = pending.get(e.data.id);
        pending.delete(e.data.id);
        if (e.data.out) p?.ok(e.data.out);
        else p?.fail(new Error(e.data.error ?? 'meshopt decode failed'));
      };
      return w;
    });
  } catch {
    workers = null;
  }
  return workers;
}

function onMain(count: number, stride: number, source: Uint8Array, mode: string, filter?: string): Promise<Uint8Array> {
  return MeshoptDecoder.ready.then(() => {
    const out = new Uint8Array(count * stride);
    MeshoptDecoder.decodeGltfBuffer(out, count, stride, source, mode, filter);
    return out;
  });
}

export const meshoptDecoder = {
  supported: true,
  ready: Promise.resolve(),
  decodeGltfBufferAsync(count: number, stride: number, source: Uint8Array, mode: string, filter?: string): Promise<Uint8Array> {
    const ws = pool();
    if (!ws) return onMain(count, stride, source, mode, filter);
    const id = ++ids;
    const w = ws[next++ % ws.length];
    // a copy goes to the worker: the source is a view into the whole .glb, which other buffers still read
    const copy = source.slice();
    return new Promise<Uint8Array>((ok, fail) => {
      pending.set(id, { ok, fail });
      w.postMessage({ id, count, stride, source: copy, mode, filter }, [copy.buffer]);
    }).catch(() => onMain(count, stride, source, mode, filter));
  },
};

/** useGLTF(url, false, false, extendGltf): meshopt decoded in workers. */
export const extendGltf = (loader: GLTFLoader) => void loader.setMeshoptDecoder(meshoptDecoder as unknown as Parameters<GLTFLoader['setMeshoptDecoder']>[0]);

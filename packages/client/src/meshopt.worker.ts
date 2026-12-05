// Decodes meshopt-compressed glTF buffers off the main thread (wiz-war-cio): gltfDecode.ts posts each buffer here.
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

type Job = { id: number; count: number; stride: number; source: Uint8Array; mode: string; filter?: string };

self.onmessage = async (e: MessageEvent<Job>) => {
  const { id, count, stride, source, mode, filter } = e.data;
  try {
    await MeshoptDecoder.ready;
    const out = new Uint8Array(count * stride);
    MeshoptDecoder.decodeGltfBuffer(out, count, stride, source, mode, filter);
    (self as unknown as Worker).postMessage({ id, out }, [out.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};

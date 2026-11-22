// Hook for the 2D board's top-down model images (wiz-war-8ew.31.2). Light: the renderer (and three.js) is
// imported only when a piece actually has a model to draw.
import { useEffect, useState } from 'react';
import { modelUrl } from './Model3D';
import type { TopDownRequest } from './topDown';

export type TopDownSpec = Omit<TopDownRequest, 'url'>;

/** The top-down image of model `id` in this state, or null (no model, still rendering, or it failed: the
 * caller draws its own shape). While a new state renders, the previous image stays up. */
export function useTopDown(id: string | null, spec: TopDownSpec): string | null {
  const url = id ? modelUrl(id) : null;
  const key = url ? JSON.stringify([url, spec]) : '';
  const [img, setImg] = useState<{ url: string; src: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    import('./topDown')
      .then((m) => m.topDown({ ...spec, url }))
      .then((src) => live && setImg({ url, src }))
      .catch((e) => console.warn('top-down render failed; using the 2D shape', e?.message ?? e));
    return () => {
      live = false;
    };
    // the key captures url and spec
  }, [key]);
  // a different model (not just a new state of the same one) never shows the old image
  return url && img?.url === url ? img.src : null;
}

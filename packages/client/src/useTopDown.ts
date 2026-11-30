// Hook for the 2D board's top-down model images (wiz-war-8ew.31.2). Light: the renderer (and three.js) is
// imported only when a piece actually has a model to draw that isn't cached (topDownCache).
import { useEffect, useState } from 'react';
import { modelUrl } from './Model3D';
import type { TopDownRequest } from './topDown';
import { cachedTopDown, topDown } from './topDownCache';
import { warn } from './telemetry';

export type TopDownSpec = Omit<TopDownRequest, 'url'> & {
  /** render order when several wait: lower first (pieces players act on before walls); not part of the image */
  priority?: number;
};

/** The top-down image of model `id` in this state, or null (no model, still rendering, or it failed: the
 * caller draws its own shape). While a new state renders, the previous image stays up. */
export function useTopDown(id: string | null, spec: TopDownSpec): string | null {
  const url = id ? modelUrl(id) : null;
  const { priority, ...look } = spec;
  const key = url ? JSON.stringify([url, look]) : '';
  const [img, setImg] = useState<{ url: string; src: string } | null>(() => {
    const src = url ? cachedTopDown({ ...look, url }) : null;
    return url && src ? { url, src } : null;
  });
  useEffect(() => {
    if (!url) return;
    let live = true;
    topDown({ ...look, url }, priority)
      .then((src) => live && setImg((cur) => (cur?.src === src ? cur : { url, src })))
      .catch((e) => warn('wizwar.client.model.fallback', 'Top-down render failed; using the 2D shape', { 'exception.message': String(e?.message ?? e), 'wizwar.board.view': '2d' }));
    return () => {
      live = false;
    };
    // the key captures url and the look
  }, [key]);
  // a different model (not just a new state of the same one) never shows the old image
  return url && img?.url === url ? img.src : null;
}

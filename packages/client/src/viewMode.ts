import { useCallback, useEffect, useState } from 'react';

export type ViewMode = '2d' | '3d';
const KEY = 'wizwar.view';

/** Whether this browser can create a WebGL context. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

function initial(): ViewMode {
  const fromUrl = new URLSearchParams(location.search).get('view');
  if (fromUrl === '2d' || fromUrl === '3d') {
    localStorage.setItem(KEY, fromUrl);
    return fromUrl;
  }
  return localStorage.getItem(KEY) === '3d' ? '3d' : '2d';
}

/** The player's preferred board view, persisted per browser. Falls back to 2D without WebGL. */
export function useViewMode() {
  const [canUse3D] = useState(webglAvailable);
  const [mode, setModeState] = useState<ViewMode>(() => (canUse3D ? initial() : '2d'));
  const setMode = useCallback((m: ViewMode) => {
    localStorage.setItem(KEY, m);
    setModeState(m);
  }, []);
  useEffect(() => {
    if (!canUse3D && mode === '3d') setModeState('2d');
  }, [canUse3D, mode]);
  return { mode, setMode, canUse3D };
}

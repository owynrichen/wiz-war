import { useCallback, useEffect, useState } from 'react';
import { useSetting } from './settings';
import { uxEvent } from './telemetry';
import { VIEW_KEY } from './viewHint';

export type ViewMode = '2d' | '3d';
const KEY = VIEW_KEY;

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
  // 3D unless the player chose 2D (wiz-war-egf); weak devices are offered 2D once (viewHint.ts)
  return localStorage.getItem(KEY) === '2d' ? '2d' : '3d';
}

/** The player's preferred board view (3D by default), persisted per browser once they choose. Falls back to 2D without WebGL, or with the 3D board
 * turned off in Graphics settings. */
export function useViewMode() {
  const [webgl] = useState(webglAvailable);
  const [board3d] = useSetting('graphics.board3d');
  const canUse3D = webgl && board3d;
  const [mode, setModeState] = useState<ViewMode>(() => (webgl && board3d ? initial() : '2d'));
  const setMode = useCallback((m: ViewMode) => {
    localStorage.setItem(KEY, m);
    setModeState(m);
    uxEvent('wizwar.ux.view', { 'wizwar.view.mode': m });
  }, []);
  useEffect(() => {
    if (!canUse3D && mode === '3d') setModeState('2d');
    // turned back on: the saved preference again
    else if (canUse3D && mode === '2d' && localStorage.getItem(KEY) !== '2d') setModeState('3d');
  }, [canUse3D, mode]);
  return { mode, setMode, canUse3D, webgl };
}

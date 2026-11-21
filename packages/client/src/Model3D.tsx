// glTF model loading for the 3D board (wiz-war-8ew.2). Every piece has a procedural stand-in; a model from
// the art manifest replaces it when one is set, and any loading error falls back to the stand-in.
// Conventions (docs/3d-style-guide.md): 1 unit = 1 square, origin at the base centre, +Z faces forward,
// clips named idle/walk/cast/hit/death, materials named "team" take the owning player's colour, and
// materials named "sector-glow" take the sector's glow colour ("sector-glow-a"/"-b": the front and back faces'
// sectors), drawn additively as light.
import { Component, lazy, Suspense, type ReactNode } from 'react';
import { artFor } from '@wizwar/engine';

const Gltf = lazy(() => import('./Gltf'));

export type { Clip } from './animation';
import type { Clip } from './animation';

/** URL of the approved/in-review model for a manifest id, or null to use the stand-in. */
export function modelUrl(id: string): string | null {
  const m = artFor('model', id)?.model;
  return m ? encodeURI(`/${m}`) : null;
}

class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    console.warn('3D model failed to load; using the stand-in', error.message);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** A modeled piece, or its procedural stand-in until a model is available. */
export function Model({ id, fallback, clip = 'idle', tint, glow }: { id: string; fallback: ReactNode; clip?: Clip; tint?: string; glow?: string | [string, string] }) {
  const url = modelUrl(id);
  if (!url) return <>{fallback}</>;
  return (
    <ModelBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <Gltf url={url} clip={clip} tint={tint} glow={glow} />
      </Suspense>
    </ModelBoundary>
  );
}

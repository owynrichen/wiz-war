// glTF model loading for the 3D board (wiz-war-8ew.2). Every piece has a procedural stand-in; a model from
// the art manifest replaces it when one is set, and any loading error falls back to the stand-in.
// Conventions (docs/3d-style-guide.md): 1 unit = 1 square, origin at the base centre, +Z faces forward,
// clips named idle/walk/cast/hit/death, materials named "team" take the owning player's colour, and
// materials named "sector-glow" take the sector's glow colour ("sector-glow-a"/"-b": the front and back faces'
// sectors), drawn additively as light.
import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import { ART_MANIFEST, artFor, artUrl } from '@wizwar/engine';
import { loadedModels } from './modelCache';
import { warn } from './telemetry';
import { getSetting } from './settings';

const Gltf = lazy(() => import('./Gltf'));
const GltfInstances = lazy(() => import('./GltfInstances'));

export type { Instance } from './GltfInstances';
import type { Instance } from './GltfInstances';

export type { Clip } from './animation';
import type { Clip } from './animation';

/** The table woods (wiz-war-8ew.46): oak is the default; walnut and inlay are options for the Graphics settings. */
export const TABLE_WOODS = ['oak', 'walnut', 'inlay'] as const;
export type TableWood = (typeof TABLE_WOODS)[number];
/** The old key for the chosen wood, now the settings store's graphics.table (settings.ts); ?table= overrides it. */
export const TABLE_SETTING = 'wizwar.table';

/** The chosen table wood: ?table=, else the saved setting, else oak. */
export function tableWood(): TableWood {
  const w: string = getSetting('graphics.table');
  return (TABLE_WOODS as readonly string[]).includes(w ?? '') ? (w as TableWood) : 'oak';
}

/** URL of the approved/in-review model for a manifest id, or null to use the stand-in. */
export function modelUrl(id: string): string | null {
  // only the chosen table is ever loaded: oak is the 'table' entry, the others their own
  if (id === 'table' && tableWood() !== 'oak') id = `table-${tableWood()}`;
  const a = artFor('model', id);
  return a?.model ? artUrl(a.model, a) : null;
}

class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    warn('wizwar.client.model.fallback', '3D model failed to load; using the stand-in', { 'exception.message': error.message });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** A modeled piece, or its procedural stand-in until a model is available. */
export function Model({
  id,
  fallback,
  clip = 'idle',
  tint,
  glow,
  parts,
  swing,
  sealed,
  stage,
  ghost,
  dial,
}: {
  id: string;
  fallback: ReactNode;
  clip?: Clip;
  tint?: string;
  glow?: string | [string, string];
  parts?: string[];
  swing?: number;
  sealed?: boolean;
  stage?: number;
  ghost?: number;
  dial?: number;
}) {
  const url = modelUrl(id);
  // the stand-in shows while the model loads; when the model arrives it fades in over the stand-in
  const [waited] = useState(() => !!url && !loadedModels.has(url));
  if (!url) return <>{fallback}</>;
  return (
    <ModelBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        {/* keyed by model: switching models (a wizard transforming) must start a fresh animation player, or
            the old model's cached clips and bone bindings play on the new skeleton and distort it */}
        <Gltf
          key={url}
          url={url}
          clip={clip}
          tint={tint}
          glow={glow}
          parts={parts}
          swing={swing}
          sealed={sealed}
          stage={stage}
          ghost={ghost}
          dial={dial}
          standIn={waited && !loadedModels.has(url) ? fallback : undefined}
        />
      </Suspense>
    </ModelBoundary>
  );
}

/** Many copies of a static model in one draw call per part (instanced), or the fallback until it loads. */
export function ModelInstances({ id, items, fallback, node }: { id: string; items: Instance[]; fallback: ReactNode; node?: string }) {
  const url = modelUrl(id);
  if (!url || !items.length) return <>{fallback}</>;
  return (
    <ModelBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <GltfInstances url={url} items={items} node={node} />
      </Suspense>
    </ModelBoundary>
  );
}

/** Start loading these models in the background (by manifest id; all board and table models when omitted: not the
 * tutorial guide), so pieces show their
 * model rather than a stand-in when they first appear. */
export function preloadModels(ids?: string[]): void {
  const urls = (ids ?? ART_MANIFEST.entries.filter((e) => e.kind === 'model' && !e.id.startsWith('table-') && e.id !== 'guide' && e.id !== 'guide-moon').map((e) => e.id))
    .map(modelUrl)
    .filter((u): u is string => !!u && !loadedModels.has(u));
  if (!urls.length) return;
  void import('./Gltf').then((m) => urls.forEach((u) => m.preloadModel(u)));
}

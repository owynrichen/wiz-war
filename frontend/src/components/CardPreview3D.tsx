import { useEffect, useMemo, useRef } from 'react';
import { AssetMetadata } from './MetadataEditor';
import Scene3D from './Scene3D';
import { sharedCardBinding } from '../data/renderCatalog';
import { mountCardScene } from './CardSceneRenderer';

type Props = {
  asset: AssetMetadata;
};

function buildSceneSummary(asset: AssetMetadata) {
  return {
    label: asset.name,
    school: asset.school ?? 'Unknown',
    cost: asset.cost ?? 'n/a',
    imagePath: asset.imagePath ?? null,
    imageUrl: asset.id ? `/api/assets/${encodeURIComponent(asset.id)}/image` : null,
    modelPath: asset.modelPath ?? sharedCardBinding.modelPath,
    frontTexturePath: asset.frontTexturePath ?? sharedCardBinding.textures.front,
    backTexturePath: asset.backTexturePath ?? sharedCardBinding.textures.back,
  };
}

export default function CardPreview3D({ asset }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scene = useMemo(() => buildSceneSummary(asset), [asset]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handle = mountCardScene(canvas, scene);
    return () => handle.dispose();
  }, [asset.id, scene]);

  return (
    <Scene3D title="3D card preview" description="Canvas renderer driven by the shared card scene catalog.">
      <div
        style={{
          width: '100%',
          minHeight: 420,
          display: 'grid',
          gap: 12,
        }}
      >
        <canvas
          ref={canvasRef}
          aria-label="Card renderer canvas"
          width={640}
          height={900}
          style={{
            width: '100%',
            height: '100%',
            minHeight: 360,
            borderRadius: 20,
            border: '1px solid rgba(0,0,0,0.12)',
            boxShadow: '0 18px 40px rgba(0,0,0,0.18)',
            background: 'linear-gradient(160deg, #f7f1df 0%, #d9c39f 100%)',
          }}
        />
        <div style={{ display: 'grid', gap: 6, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', fontSize: 11, color: '#555' }}>
          <div>Mesh: {scene.modelPath}</div>
          <div>Front texture: {scene.frontTexturePath}</div>
          <div>Back texture: {scene.backTexturePath}</div>
        </div>
        <div style={{ fontSize: 12, color: '#666' }}>
          {scene.label} · {scene.school} · Cost {scene.cost}
        </div>
      </div>
    </Scene3D>
  );
}

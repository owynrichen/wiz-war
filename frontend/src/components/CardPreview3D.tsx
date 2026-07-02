import { useEffect, useMemo, useRef } from 'react';
import { AssetMetadata } from './MetadataEditor';
import Scene3D from './Scene3D';
import { sharedCardBinding } from '../data/renderCatalog';
import { mountCardScene } from './CardSceneRenderer';
import { OcrData } from './OcrCompare';

type Props = {
  asset: AssetMetadata;
  ocr?: OcrData | null;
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

export default function CardPreview3D({ asset, ocr }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scene = useMemo(() => buildSceneSummary(asset), [asset]);
  const fieldPresence = ocr?.fieldPresence ?? { name: false, school: false, cost: false, rulesText: false, art: false };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handle = mountCardScene(canvas, scene);
    return () => handle.dispose();
  }, [scene]);

  return (
    <Scene3D title="3D card preview" description="Canvas renderer driven by the shared card scene catalog.">
      <div
        style={{
          width: '100%',
          minHeight: 420,
          display: 'grid',
          gap: 12,
          position: 'relative',
        }}
      >
        <canvas
          key={asset.id}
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
        {ocr ? (
          <div
            style={{
              position: 'absolute',
              inset: 16,
              borderRadius: 20,
              pointerEvents: 'none',
              border: '2px solid rgba(255,255,255,0.35)',
              boxShadow: 'inset 0 0 0 2px rgba(0,0,0,0.06)',
            }}
          >
            <div style={{ position: 'absolute', top: 14, left: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {[
                ['Name', fieldPresence.name],
                ['School', fieldPresence.school],
                ['Cost', fieldPresence.cost],
                ['Rules', fieldPresence.rulesText],
                ['Art', fieldPresence.art],
              ].map(([label, captured]) => (
                <span
                  key={label}
                  style={{
                    padding: '4px 8px',
                    borderRadius: 999,
                    fontSize: 11,
                    background: captured ? 'rgba(22, 101, 52, 0.88)' : 'rgba(153, 27, 27, 0.88)',
                    color: '#fff',
                  }}
                >
                  {label}: {captured ? 'captured' : 'missed'}
                </span>
              ))}
            </div>
          </div>
        ) : null}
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

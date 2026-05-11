import { useState } from 'react';
import { AssetMetadata } from './MetadataEditor';
import Scene3D from './Scene3D';
import { sharedCardBinding } from '../data/renderCatalog';

type Props = {
  asset: AssetMetadata;
};

export default function CardPreview3D({ asset }: Props) {
  const [flipped, setFlipped] = useState(false);
  const imageSrc = asset.id ? `/api/assets/${encodeURIComponent(asset.id)}/image` : null;
  const modelPath = asset.modelPath ?? sharedCardBinding.modelPath;
  const backTexturePath = asset.backTexturePath ?? sharedCardBinding.textures.back;

  return (
    <Scene3D
      title="3D card preview"
      description="Shared scene shell for the editor and the in-game renderer."
      controls={
        <button
          type="button"
          onClick={() => setFlipped((current) => !current)}
          style={{
            padding: '6px 10px',
            borderRadius: 999,
            border: '1px solid #bbb',
            background: '#fff',
          }}
        >
          {flipped ? 'Show front' : 'Show back'}
        </button>
      }
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          transformStyle: 'preserve-3d',
          transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
          transition: 'transform 300ms ease',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            padding: 18,
            transform: flipped ? 'translateZ(0) rotateY(180deg)' : 'translateZ(0)',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              borderRadius: 16,
              border: '1px solid rgba(0,0,0,0.18)',
              overflow: 'hidden',
              background: flipped ? '#261b31' : '#f7f1df',
              boxShadow: '0 18px 40px rgba(0,0,0,0.18)',
              display: 'grid',
              gridTemplateRows: 'auto 1fr auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', padding: 18, paddingBottom: 0 }}>
              <span>{flipped ? 'Shared Back' : asset.school ?? 'Unknown'}</span>
              <span>{flipped ? 'Back' : 'Front'}</span>
            </div>
            <div style={{ display: 'grid', placeItems: 'center', textAlign: 'center', padding: 18 }}>
              {!flipped ? (
                <div style={{ display: 'grid', gap: 10, width: '100%' }}>
                  <div style={{ fontSize: 26, fontWeight: 800 }}>{asset.name}</div>
                  {imageSrc ? <img src={imageSrc} alt={asset.name} style={{ width: '100%', borderRadius: 12, objectFit: 'cover' }} /> : null}
                  <div style={{ fontSize: 14 }}>Cost: {asset.cost ?? 'n/a'}</div>
                  <div style={{ fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{asset.canonical_text ?? 'No canonical text yet.'}</div>
                  <div style={{ fontSize: 11, color: '#666', textAlign: 'left' }}>Mesh: {modelPath}</div>
                  <div style={{ fontSize: 11, color: '#666', textAlign: 'left' }}>Front texture: {asset.frontTexturePath ?? 'imagePath'}</div>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 12, placeItems: 'center' }}>
                  <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 2 }}>WIZ WAR</div>
                  <div style={{ width: 220, height: 220, borderRadius: 999, border: '1px solid rgba(255,255,255,0.18)', display: 'grid', placeItems: 'center' }}>
                    <div style={{ fontSize: 52 }}>✦</div>
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.9, maxWidth: 220, textAlign: 'center' }}>Shared card back used across the asset editor and game renderer.</div>
                  <div style={{ fontSize: 11, color: '#cdb8e2', textAlign: 'center' }}>Back texture: {backTexturePath}</div>
                </div>
              )}
            </div>
            <div style={{ fontSize: 11, opacity: 0.8, textAlign: 'right', padding: 18, paddingTop: 0 }}>{flipped ? 'Shared card back' : 'Review preview'}</div>
          </div>
        </div>
      </div>
    </Scene3D>
  );
}

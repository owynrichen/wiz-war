import { useState } from 'react';
import { AssetMetadata } from './MetadataEditor';

type Props = {
  asset: AssetMetadata;
};

function CardFace({ title, children, flipped }: { title: string; children: React.ReactNode; flipped: boolean }) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        backfaceVisibility: 'hidden',
        transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
        boxSizing: 'border-box',
        borderRadius: 16,
        padding: 18,
        border: '1px solid rgba(0,0,0,0.18)',
        background: flipped ? '#261b31' : '#f7f1df',
        color: flipped ? '#f4e9ff' : '#24170f',
        display: 'grid',
        gridTemplateRows: 'auto 1fr auto',
        boxShadow: '0 18px 40px rgba(0,0,0,0.18)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' }}>
        <span>{title}</span>
        <span>{flipped ? 'Back' : 'Front'}</span>
      </div>
      <div style={{ display: 'grid', placeItems: 'center', textAlign: 'center' }}>{children}</div>
      <div style={{ fontSize: 11, opacity: 0.8, textAlign: 'right' }}>{flipped ? 'Shared card back' : 'Review preview'}</div>
    </div>
  );
}

export default function CardPreview3D({ asset }: Props) {
  const [flipped, setFlipped] = useState(false);
  const imageSrc = asset.id ? `/api/assets/${encodeURIComponent(asset.id)}/image` : null;

  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <div style={{ fontSize: 12, color: '#666' }}>3D card preview</div>
      <button
        type="button"
        onClick={() => setFlipped((current) => !current)}
        style={{
          alignSelf: 'start',
          padding: '6px 10px',
          borderRadius: 999,
          border: '1px solid #bbb',
          background: '#fff',
        }}
      >
        {flipped ? 'Show front' : 'Show back'}
      </button>
      <div
        style={{
          perspective: '1600px',
          width: '100%',
          maxWidth: 360,
        }}
      >
        <div
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '5 / 7',
          transformStyle: 'preserve-3d',
          transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
          transition: 'transform 300ms ease',
          overflow: 'hidden',
        }}
      >
          <CardFace title={asset.school ?? 'Unknown'} flipped={false}>
            <div style={{ display: 'grid', gap: 10, width: '100%' }}>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{asset.name}</div>
              {imageSrc ? (
                <img
                  src={imageSrc}
                  alt={asset.name}
                  style={{ width: '100%', borderRadius: 12, border: '1px solid rgba(0,0,0,0.12)', objectFit: 'cover' }}
                />
              ) : null}
              <div style={{ fontSize: 14 }}>Cost: {asset.cost ?? 'n/a'}</div>
              <div style={{ fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{asset.canonical_text ?? 'No canonical text yet.'}</div>
            </div>
          </CardFace>

          <CardFace title="Shared Back" flipped>
            <div style={{ display: 'grid', gap: 12, placeItems: 'center' }}>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 2 }}>WIZ WAR</div>
              <div style={{ width: 220, height: 220, borderRadius: 999, border: '1px solid rgba(255,255,255,0.18)', display: 'grid', placeItems: 'center' }}>
                <div style={{ fontSize: 52 }}>✦</div>
              </div>
              <div style={{ fontSize: 12, opacity: 0.9, maxWidth: 220, textAlign: 'center' }}>
                Shared card back used across the asset editor and game renderer.
              </div>
            </div>
          </CardFace>
        </div>
      </div>
    </section>
  );
}

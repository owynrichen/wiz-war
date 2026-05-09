import { useMemo, useState } from 'react';
import MetadataEditor, { AssetMetadata } from './MetadataEditor';

type Props = {
  assets: AssetMetadata[];
};

function AssetPreview({ asset }: { asset: AssetMetadata }) {
  return (
    <div style={{ border: '1px solid #ddd', borderRadius: 8, padding: 16, background: '#fafafa' }}>
      <div style={{ fontSize: 12, color: '#666' }}>Asset preview</div>
      <div style={{ fontSize: 24, fontWeight: 700, marginTop: 8 }}>{asset.name}</div>
      <div style={{ marginTop: 8 }}>{asset.school ?? 'Unknown school'}</div>
      <div>Cost: {asset.cost ?? 'n/a'}</div>
      <div style={{ marginTop: 12, fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>{asset.canonical_text ?? 'No canonical text yet.'}</div>
    </div>
  );
}

export default function AssetReviewPage({ assets }: Props) {
  const [selectedId, setSelectedId] = useState(assets[0]?.id ?? '');
  const [drafts, setDrafts] = useState<Record<string, AssetMetadata>>(
    () => Object.fromEntries(assets.map((asset) => [asset.id, asset]))
  );

  const selectedAsset = drafts[selectedId] ?? assets[0];
  const list = useMemo(() => assets, [assets]);

  if (!selectedAsset) {
    return <p>No assets available.</p>;
  }

  return (
    <section style={{ display: 'grid', gap: 24 }}>
      <header>
        <h2>Asset Review</h2>
        <p>Select an asset, compare the preview, and edit its canonical metadata.</p>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 24, alignItems: 'start' }}>
        <aside style={{ border: '1px solid #ddd', borderRadius: 8, padding: 12 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Assets</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {list.map((asset) => (
              <button
                key={asset.id}
                type="button"
                onClick={() => setSelectedId(asset.id)}
                style={{
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: asset.id === selectedAsset.id ? '2px solid #333' : '1px solid #ccc',
                  background: asset.id === selectedAsset.id ? '#f2f2f2' : '#fff'
                }}
              >
                <div style={{ fontWeight: 600 }}>{asset.name}</div>
                <div style={{ fontSize: 12, color: '#666' }}>{asset.school ?? 'Unknown school'}</div>
              </button>
            ))}
          </div>
        </aside>

        <div style={{ display: 'grid', gap: 20 }}>
          <AssetPreview asset={selectedAsset} />

          <MetadataEditor
            value={selectedAsset}
            onChange={(next) => setDrafts((current) => ({ ...current, [next.id]: next }))}
          />
        </div>
      </div>
    </section>
  );
}

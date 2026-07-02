import { useMemo, useState } from 'react';
import CardPreview3D from './CardPreview3D';
import OcrCompare, { OcrData } from './OcrCompare';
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
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 12px', marginTop: 12 }}>
        <dt>Asset ID</dt>
        <dd>{asset.id}</dd>
        <dt>Card ID</dt>
        <dd>{asset.card_id}</dd>
        <dt>Source</dt>
        <dd>{asset.source ?? 'n/a'}</dd>
        <dt>Verified</dt>
        <dd>{asset.verified_at}</dd>
        <dt>Verified By</dt>
        <dd>{asset.manualVerification.verified_by ?? 'n/a'}</dd>
        <dt>Verification Notes</dt>
        <dd>{asset.manualVerification.notes ?? 'n/a'}</dd>
        <dt>Verify Path</dt>
        <dd>{asset.manualVerification.verifyPath ?? 'n/a'}</dd>
      </dl>
      <div>Cost: {asset.cost ?? 'n/a'}</div>
      <div style={{ marginTop: 12, fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>{asset.canonical_text ?? 'No canonical text yet.'}</div>
      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 12, color: '#666', marginBottom: 6 }}>Raw JSON</div>
        <pre style={{ margin: 0, padding: 12, borderRadius: 6, background: '#fff', overflowX: 'auto', fontSize: 12 }}>
          {JSON.stringify(asset, null, 2)}
        </pre>
      </div>
    </div>
  );
}

export default function AssetReviewPage({ assets }: Props) {
  const [assetList, setAssetList] = useState(assets);
  const [selectedId, setSelectedId] = useState(assets[0]?.id ?? '');
  const [drafts, setDrafts] = useState<Record<string, AssetMetadata>>(
    () => Object.fromEntries(assets.map((asset) => [asset.id, asset]))
  );
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [ocr, setOcr] = useState<OcrData | null>(null);

  const selectedAsset = drafts[selectedId] ?? assetList[0];
  const list = useMemo(() => assetList, [assetList]);

  async function refreshAssets(keepSelectedId: string) {
    const response = await fetch('/api/assets');
    if (!response.ok) {
      throw new Error(`Refresh failed (${response.status})`);
    }

    const next = (await response.json()) as AssetMetadata[];
    setAssetList(next);
    setDrafts(Object.fromEntries(next.map((asset) => [asset.id, asset])));

    if (next.some((asset) => asset.id === keepSelectedId)) {
      setSelectedId(keepSelectedId);
    } else if (next[0]) {
      setSelectedId(next[0].id);
    }
  }

  async function saveSelectedAsset() {
    if (!selectedAsset) return;
    setSaveState('saving');
    setSaveError(null);

    try {
      const response = await fetch(`/api/assets/${encodeURIComponent(selectedAsset.id)}/metadata`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(selectedAsset),
      });

      if (!response.ok) {
        throw new Error(`Save failed (${response.status})`);
      }

      await refreshAssets(selectedAsset.id);
      setSaveState('saved');
    } catch (err) {
      setSaveState('error');
      setSaveError(err instanceof Error ? err.message : 'Save failed');
    }
  }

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

          <OcrCompare assetId={selectedAsset.id} onLoaded={setOcr} />

          <CardPreview3D asset={selectedAsset} ocr={ocr} />

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" onClick={saveSelectedAsset} disabled={saveState === 'saving'}>
              {saveState === 'saving' ? 'Saving...' : 'Save changes'}
            </button>
            {saveState === 'saved' ? <span>Saved</span> : null}
            {saveError ? <span role="alert">{saveError}</span> : null}
          </div>

          <MetadataEditor
            value={selectedAsset}
            onChange={(next) => setDrafts((current) => ({ ...current, [next.id]: next }))}
          />
        </div>
      </div>
    </section>
  );
}

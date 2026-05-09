import { useEffect, useState } from 'react';
import AssetReviewPage from './components/AssetReviewPage';
import { AssetMetadata } from './components/MetadataEditor';

const initialAsset: AssetMetadata = {
  id: 'demo-asset',
  card_id: 'demo-asset',
  name: 'Demo Asset',
  school: 'Mentalism',
  cost: 2,
  canonical_text: 'Edit me',
  source: 'demo',
  verified_at: new Date().toISOString(),
  manualVerification: {
    verified_by: null,
    verified_at: null,
    notes: null,
    verifyPath: null,
  },
};

export default function App() {
  const [assets, setAssets] = useState<AssetMetadata[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    async function loadAssets() {
      try {
        const response = await fetch('/api/assets');
        if (!response.ok) throw new Error(`Failed to load assets (${response.status})`);
        const next = (await response.json()) as AssetMetadata[];
        if (alive) setAssets(next);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Failed to load assets');
      }
    }

    loadAssets();

    return () => {
      alive = false;
    };
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>Wiz War</h1>
      <p>Frontend scaffold is ready.</p>
      <p>Backend API requests will proxy to <code>/api</code>.</p>
      {error ? <p role="alert">{error}</p> : null}
      {assets ? <AssetReviewPage assets={assets} /> : <p>Loading assets...</p>}
    </main>
  );
}

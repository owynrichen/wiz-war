import { useEffect, useState } from 'react';
import AssetReviewPage from './components/AssetReviewPage';
import GameShell from './components/GameShell';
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
  const [mode, setMode] = useState<'editor' | 'game'>('editor');

  async function loadAssets() {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch('/api/assets');
      if (response.ok) {
        const next = (await response.json()) as AssetMetadata[];
        setAssets(next);
        return;
      }

      if (response.status !== 502 || attempt === 1) {
        throw new Error(formatAssetLoadError(response.status));
      }
    }
  }

  function formatAssetLoadError(status: number) {
    if (status === 502) {
      return 'Failed to load assets: the frontend proxy could not reach the backend. Check that the backend is running on 127.0.0.1:8081. (502)';
    }

    return `Failed to load assets (${status})`;
  }

  useEffect(() => {
    let alive = true;

    loadAssets().catch((err) => {
      if (alive) setError(err instanceof Error ? err.message : 'Failed to load assets');
    });

    return () => {
      alive = false;
    };
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <div>
          <h1>Wiz War</h1>
          <p>Frontend scaffold is ready.</p>
          <p>Backend API requests will proxy to <code>/api</code>.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={() => setMode('editor')} disabled={mode === 'editor'}>
            Editor
          </button>
          <button type="button" onClick={() => setMode('game')} disabled={mode === 'game'}>
            Game
          </button>
        </div>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {assets ? mode === 'editor' ? <AssetReviewPage assets={assets} /> : <GameShell /> : <p>Loading assets...</p>}
    </main>
  );
}

import { useState } from 'react';
import MetadataEditor, { AssetMetadata } from './components/MetadataEditor';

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
  const [asset, setAsset] = useState(initialAsset);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>Wiz War</h1>
      <p>Frontend scaffold is ready.</p>
      <p>Backend API requests will proxy to <code>/api</code>.</p>
      <MetadataEditor value={asset} onChange={setAsset} />
    </main>
  );
}

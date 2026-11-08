import { useEffect, useState } from 'react';
import { FRONTEND_VERSION } from './version';

export default function App() {
  const [backendVersion, setBackendVersion] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/version')
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!cancelled && body?.version) setBackendVersion(body.version);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>Wiz War</h1>
      <p>Frontend scaffold is ready.</p>
      <p>
        Backend API requests will proxy to <code>/api</code>.
      </p>
      <footer style={{ marginTop: 32, fontSize: 12, color: '#666' }} data-testid="version">
        Frontend v{FRONTEND_VERSION} · Backend {backendVersion ? `v${backendVersion}` : 'unavailable'}
        {backendVersion && backendVersion !== FRONTEND_VERSION && FRONTEND_VERSION !== 'dev' && (
          <strong> — versions differ, reload to update</strong>
        )}
      </footer>
    </main>
  );
}

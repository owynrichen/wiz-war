import { useEffect, useState } from 'react';

export type OcrData = {
  id: string;
  card_id: string;
  name: string | null;
  imagePath: string | null;
  transcriptionConfidence: number | null;
  notes: string | null;
  canonicalEffectText: string | null;
  canonical_text: string | null;
  parsedEffectAST: unknown | null;
  rawOcrText: string | null;
  rawOcrPath: string | null;
  capturedAt?: string | null;
  fieldPresence?: {
    name: boolean;
    school: boolean;
    cost: boolean;
    rulesText: boolean;
    art: boolean;
  };
};

type Props = {
  assetId: string;
  onLoaded?: (ocr: OcrData | null) => void;
};

export default function OcrCompare({ assetId, onLoaded }: Props) {
  const [ocr, setOcr] = useState<OcrData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const fieldPresence = ocr?.fieldPresence ?? { name: false, school: false, cost: false, rulesText: false, art: false };

  async function readErrorMessage(response: Response, fallback: string) {
    try {
      const body = await response.json();
      if (body && typeof body.error === 'string') return body.error;
    } catch {
      try {
        const text = await response.text();
        if (text) return text;
      } catch {
        // ignore and fall through
      }
    }

    return fallback;
  }

  useEffect(() => {
    let active = true;

    async function loadOcr() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(`/api/assets/${encodeURIComponent(assetId)}/ocr`);
        if (!response.ok) throw new Error(`OCR load failed (${response.status})`);
        const next = (await response.json()) as OcrData;
        if (!active) return;
        setOcr(next);
        setStatus('Loaded existing OCR transcript');
        onLoaded?.(next);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'OCR load failed');
        setOcr(null);
        setStatus(null);
        onLoaded?.(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    setOcr(null);
    setError(null);
    setLoading(false);
    setStatus(null);
    onLoaded?.(null);

    if (assetId) {
      void loadOcr();
    }

    return () => {
      active = false;
      onLoaded?.(null);
    };
  }, [assetId, onLoaded]);

  async function recaptureOcr() {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/assets/${encodeURIComponent(assetId)}/ocr/recapture`, { method: 'POST' });
      if (!response.ok) {
        const detail = await readErrorMessage(response, 'unknown error');
        throw new Error(`OCR recapture failed for ${assetId}: ${detail} (${response.status})`);
      }
      const next = (await response.json()) as OcrData;
      setOcr(next);
      setStatus(next.capturedAt ? `Recaptured at ${next.capturedAt}` : 'Recaptured OCR transcript');
      onLoaded?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : `OCR recapture failed for ${assetId}`);
      setOcr(null);
      setStatus(null);
      onLoaded?.(null);
    } finally {
      setLoading(false);
    }
  }

  const captureItems = ocr
    ? [
        ['Name', fieldPresence.name],
        ['School', fieldPresence.school],
        ['Cost', fieldPresence.cost],
        ['Rules text', fieldPresence.rulesText],
        ['Art', fieldPresence.art],
      ]
    : [];

  return (
    <section style={{ border: '1px solid #ddd', borderRadius: 8, padding: 16, background: '#fafafa', display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ fontSize: 12, color: '#666' }}>OCR compare</div>
        <button type="button" onClick={recaptureOcr} disabled={loading}>
          {loading ? 'Updating OCR...' : 'Recapture OCR'}
        </button>
      </div>
      {status ? <div style={{ fontSize: 12, color: '#555' }}>{status}</div> : null}
      {error ? <div role="alert">{error}</div> : null}
      {!ocr ? (
        <div>{loading ? 'Loading OCR transcript...' : 'OCR transcript will load automatically for the selected asset.'}</div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {captureItems.map(([label, captured]) => (
              <span
                key={label}
                style={{
                  padding: '4px 8px',
                  borderRadius: 999,
                  fontSize: 12,
                  background: captured ? '#d9f5dd' : '#f7d5d5',
                  color: captured ? '#175d20' : '#7a1f1f',
                  border: `1px solid ${captured ? '#9fd6a8' : '#e4a6a6'}`,
                }}
              >
                {label}: {captured ? 'captured' : 'missed'}
              </span>
            ))}
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            <div><strong>OCR name:</strong> {ocr.name ?? 'n/a'}</div>
            <div><strong>OCR text:</strong> {ocr.canonicalEffectText ?? 'n/a'}</div>
            <div><strong>Canonical text:</strong> {ocr.canonical_text ?? 'n/a'}</div>
            <div><strong>Confidence:</strong> {ocr.transcriptionConfidence ?? 'n/a'}</div>
            <div><strong>Notes:</strong> {ocr.notes ?? 'n/a'}</div>
            <div><strong>OCR source:</strong> {ocr.rawOcrPath ?? 'n/a'}</div>
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontWeight: 700 }}>Raw OCR transcript</div>
            <pre style={{ margin: 0, padding: 12, borderRadius: 6, background: '#fff', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
              {ocr.rawOcrText ?? 'No transcript available.'}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
}

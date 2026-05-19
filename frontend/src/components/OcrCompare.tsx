import { useEffect, useState } from 'react';

type OcrData = {
  id: string;
  card_id: string;
  name: string | null;
  imagePath: string | null;
  transcriptionConfidence: number | null;
  notes: string | null;
  canonicalEffectText: string | null;
  canonical_text: string | null;
  parsedEffectAST: unknown | null;
};

type Props = {
  assetId: string;
};

export default function OcrCompare({ assetId }: Props) {
  const [ocr, setOcr] = useState<OcrData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    async function loadOcr() {
      try {
        const response = await fetch(`/api/assets/${encodeURIComponent(assetId)}/ocr`);
        if (!response.ok) throw new Error(`OCR load failed (${response.status})`);
        const next = (await response.json()) as OcrData;
        if (alive) setOcr(next);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'OCR load failed');
      }
    }

    loadOcr();

    return () => {
      alive = false;
    };
  }, [assetId]);

  return (
    <section style={{ border: '1px solid #ddd', borderRadius: 8, padding: 16, background: '#fafafa', display: 'grid', gap: 12 }}>
      <div style={{ fontSize: 12, color: '#666' }}>OCR compare</div>
      {error ? <div role="alert">{error}</div> : null}
      {!ocr ? (
        <div>Loading OCR...</div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <div><strong>OCR name:</strong> {ocr.name ?? 'n/a'}</div>
          <div><strong>OCR text:</strong> {ocr.canonicalEffectText ?? 'n/a'}</div>
          <div><strong>Canonical text:</strong> {ocr.canonical_text ?? 'n/a'}</div>
          <div><strong>Confidence:</strong> {ocr.transcriptionConfidence ?? 'n/a'}</div>
          <div><strong>Notes:</strong> {ocr.notes ?? 'n/a'}</div>
        </div>
      )}
    </section>
  );
}

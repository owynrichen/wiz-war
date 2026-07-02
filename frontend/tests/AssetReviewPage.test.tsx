import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AssetReviewPage from '../src/components/AssetReviewPage';
import { AssetMetadata } from '../src/components/MetadataEditor';

const assets: AssetMetadata[] = [
  {
    id: 'asset-1',
    card_id: 'asset-1',
    name: 'First Asset',
    school: 'Mentalism',
    cost: 2,
    canonical_text: 'First text',
    imagePath: 'assets/cards/Mentalism/First Asset.png',
    source: 'demo',
    verified_at: '2026-05-04T00:00:00.000Z',
    manualVerification: {
      verified_by: null,
      verified_at: null,
      notes: null,
      verifyPath: null,
    },
  },
  {
    id: 'asset-2',
    card_id: 'asset-2',
    name: 'Second Asset',
    school: 'Chaos',
    cost: 3,
    canonical_text: 'Second text',
    imagePath: 'assets/cards/Chaos/Second Asset.png',
    source: 'demo',
    verified_at: '2026-05-04T00:00:00.000Z',
    manualVerification: {
      verified_by: null,
      verified_at: null,
      notes: null,
      verifyPath: null,
    },
  },
];

describe('AssetReviewPage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/ocr')) {
          if (url.includes('/recapture')) {
            return new Response(JSON.stringify({
              id: 'asset-1',
              card_id: 'asset-1',
              name: 'First Asset',
              canonicalEffectText: 'First OCR text',
              canonical_text: 'First text',
              transcriptionConfidence: 0.9,
              notes: null,
              imagePath: null,
              parsedEffectAST: null,
              rawOcrText: 'First Asset\nMentalism\nCost 2\nFirst OCR text',
              rawOcrPath: 'specs/001-wizwar-multiplayer/sources/ocr/asset-1.txt',
              fieldPresence: { name: true, school: true, cost: true, rulesText: true, art: false },
              capturedAt: '2026-05-04T00:00:00.000Z',
            }), { status: 200 });
          }
          return new Response(JSON.stringify({
            id: 'asset-1',
            card_id: 'asset-1',
            name: 'First Asset',
            canonicalEffectText: 'First OCR text',
            canonical_text: 'First text',
            transcriptionConfidence: 0.9,
            notes: null,
            imagePath: null,
            parsedEffectAST: null,
            rawOcrText: 'First Asset\nMentalism\nCost 2\nFirst OCR text',
            rawOcrPath: 'specs/001-wizwar-multiplayer/sources/ocr/asset-1.txt',
            fieldPresence: { name: true, school: true, cost: true, rulesText: true, art: false },
          }), { status: 200 });
        }
        if (url.includes('/metadata')) return new Response('{}', { status: 201 });
        return new Response(JSON.stringify(assets), { status: 200 });
      }) as never
    );
  });

  it('shows the selected asset, preview, and save state', async () => {
    const user = userEvent.setup();
    render(<AssetReviewPage assets={assets} />);

    expect(screen.getByRole('heading', { name: 'Asset Review' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /First Asset/ })).toBeInTheDocument();
    expect(screen.getByText('Asset ID')).toBeInTheDocument();
    expect(screen.getByText('Card ID')).toBeInTheDocument();
    expect(screen.getByText('Source')).toBeInTheDocument();
    expect(screen.getByText(/"name": "First Asset"/)).toBeInTheDocument();
    expect(screen.getByText('3D card preview')).toBeInTheDocument();
    expect(screen.getByLabelText('Card renderer canvas')).toBeInTheDocument();
    expect(screen.getByText('Mesh: /assets/models/card/card.obj')).toBeInTheDocument();
    expect(screen.getByText('Front texture: imagePath')).toBeInTheDocument();
    expect(screen.getByDisplayValue('First Asset')).toBeInTheDocument();
    expect((await screen.findAllByText('Name: captured')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Recapture OCR' }));
    const ocrSection = screen.getByText('OCR compare').closest('section');
    expect(ocrSection).toBeTruthy();
    expect(within(ocrSection as HTMLElement).getByText('Name: captured')).toBeInTheDocument();
    expect(within(ocrSection as HTMLElement).getByText('Raw OCR transcript')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(screen.getByText(/"name": "First Asset"/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Second Asset/ }));
    expect(screen.getByRole('button', { name: /Second Asset/ })).toHaveStyle('border: 2px solid rgb(51, 51, 51)');
    expect(screen.getByDisplayValue('Second Asset')).toBeInTheDocument();
  });

  it('updates the preview when a different asset is selected', async () => {
    const user = userEvent.setup();
    render(<AssetReviewPage assets={assets} />);

    expect(screen.getByText('Mesh: /assets/models/card/card.obj')).toBeInTheDocument();
    expect(screen.getByText('Front texture: imagePath')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Second Asset/ }));

    expect(screen.getByText('Mesh: /assets/models/card/card.obj')).toBeInTheDocument();
    expect(screen.getByText('Second Asset · Chaos · Cost 3')).toBeInTheDocument();
  });
});

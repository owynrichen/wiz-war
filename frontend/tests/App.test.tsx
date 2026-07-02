import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import App from '../src/App';

const assets = [
  {
    id: 'asset-1',
    card_id: 'asset-1',
    name: 'Loaded Asset',
    school: 'Mentalism',
    cost: 2,
    canonical_text: 'Loaded text',
    imagePath: 'assets/cards/Mentalism/Loaded Asset.png',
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

const ocrAsset1 = {
  id: 'asset-1',
  card_id: 'asset-1',
  name: 'Loaded Asset',
  canonicalEffectText: 'Loaded OCR text',
  canonical_text: 'Loaded text',
  transcriptionConfidence: 1,
  notes: null,
  imagePath: null,
  parsedEffectAST: null,
  rawOcrText: 'Loaded Asset\nMentalism\nCost 2\nLoaded OCR text',
  rawOcrPath: 'specs/001-wizwar-multiplayer/sources/ocr/asset-1.txt',
  fieldPresence: { name: true, school: true, cost: true, rulesText: true, art: false },
};

const ocrAsset2 = {
  id: 'asset-2',
  card_id: 'asset-2',
  name: 'Second Asset',
  canonicalEffectText: 'Second OCR text',
  canonical_text: 'Second text',
  transcriptionConfidence: 0.5,
  notes: 'second',
  imagePath: null,
  parsedEffectAST: null,
  rawOcrText: 'Second Asset\nChaos\nCost 3\nSecond OCR text',
  rawOcrPath: 'specs/001-wizwar-multiplayer/sources/ocr/asset-2.txt',
  fieldPresence: { name: true, school: true, cost: true, rulesText: true, art: false },
};

describe('App', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/ocr')) {
          return new Response(JSON.stringify(ocrAsset1), { status: 200 });
        }
        return new Response(JSON.stringify(assets), { status: 200 });
      }) as never
    );
  });

  it('renders the project title and local run hint', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Wiz War' })).toBeInTheDocument();
    expect(screen.getByText(/Loading assets/i)).toBeInTheDocument();
  });

  it('switches to the game shell', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Game' }));

    expect(screen.getByRole('heading', { name: 'Game UI' })).toBeInTheDocument();
    expect(screen.getByLabelText('Shared card scene')).toBeInTheDocument();
  });

  it('shows OCR compare data in the editor', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('Loaded OCR text');

    expect(await screen.findByText('OCR compare')).toBeInTheDocument();
    expect(await screen.findByText('Loaded OCR text')).toBeInTheDocument();
    expect(screen.getByText('Canonical text:')).toBeInTheDocument();
    expect(screen.getAllByText('Name: captured').length).toBeGreaterThan(0);
    expect(screen.getByText('Raw OCR transcript')).toBeInTheDocument();
  });

  it('refreshes the OCR compare panel when selecting a different card', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/ocr')) {
          if (url.includes('asset-2')) {
            return new Response(JSON.stringify(ocrAsset2), { status: 200 });
          }
          return new Response(JSON.stringify(ocrAsset1), { status: 200 });
        }
        return new Response(JSON.stringify([
          ...assets,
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
        ]), { status: 200 });
      }) as never
    );

    render(<App />);

    await screen.findByText('Loaded OCR text');
    expect(await screen.findByText('Loaded OCR text')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Second Asset/ }));
    expect(await screen.findByText('Second OCR text')).toBeInTheDocument();
  });

  it('surfaces a backend 500 when assets fail to load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/assets')) {
          return new Response('server error', { status: 500 });
        }
        return new Response(JSON.stringify({ id: 'asset-1', card_id: 'asset-1', name: 'Loaded Asset', canonicalEffectText: 'Loaded OCR text', canonical_text: 'Loaded text', transcriptionConfidence: 1, notes: null, imagePath: null, parsedEffectAST: null }), { status: 200 });
      }) as never
    );

    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load assets (500)');
  });

  it('surfaces a backend 502 when assets fail to load through the proxy', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/assets')) {
          return new Response('bad gateway', { status: 502 });
        }
        return new Response(JSON.stringify({ id: 'asset-1', card_id: 'asset-1', name: 'Loaded Asset', canonicalEffectText: 'Loaded OCR text', canonical_text: 'Loaded text', transcriptionConfidence: 1, notes: null, imagePath: null, parsedEffectAST: null }), { status: 200 });
      }) as never
    );

    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('the frontend proxy could not reach the backend');
  });

  it('retries once after a transient backend 502', async () => {
    let assetCalls = 0;
    const fetchMock = vi.fn(async (input) => {
      const url = String(input);
      if (url === '/api/assets') {
        assetCalls += 1;
        if (assetCalls === 1) {
          return new Response('bad gateway', { status: 502 });
        }
        return new Response(JSON.stringify(assets), { status: 200 });
      }
      return new Response(JSON.stringify({ id: 'asset-1', card_id: 'asset-1', name: 'Loaded Asset', canonicalEffectText: 'Loaded OCR text', canonical_text: 'Loaded text', transcriptionConfidence: 1, notes: null, imagePath: null, parsedEffectAST: null }), { status: 200 });
    }) as never;

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect((await screen.findAllByText('Loaded Asset')).length).toBeGreaterThan(0);
    expect(assetCalls).toBe(2);
  });
});

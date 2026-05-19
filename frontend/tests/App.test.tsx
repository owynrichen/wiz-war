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

describe('App', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/ocr')) {
          return new Response(JSON.stringify({ id: 'asset-1', card_id: 'asset-1', name: 'Loaded Asset', canonicalEffectText: 'Loaded OCR text', canonical_text: 'Loaded text', transcriptionConfidence: 1, notes: null, imagePath: null, parsedEffectAST: null }), { status: 200 });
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
    render(<App />);

    expect(await screen.findByText('OCR compare')).toBeInTheDocument();
    expect(screen.getByText('Loaded OCR text')).toBeInTheDocument();
    expect(screen.getByText('Canonical text:')).toBeInTheDocument();
  });
});

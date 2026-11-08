import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import App from '../src/App';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('renders the project title and local run hint', () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Wiz War' })).toBeInTheDocument();
    expect(screen.getByText(/Frontend scaffold is ready/i)).toBeInTheDocument();
  });

  it('shows the frontend and backend versions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ version: '0.1.0+1.abc1234' }) }));
    render(<App />);

    await waitFor(() => expect(screen.getByTestId('version')).toHaveTextContent('Backend v0.1.0+1.abc1234'));
    expect(screen.getByTestId('version')).toHaveTextContent(/Frontend v/);
  });

  it('reports the backend as unavailable when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    render(<App />);

    await waitFor(() => expect(screen.getByTestId('version')).toHaveTextContent('Backend unavailable'));
  });
});

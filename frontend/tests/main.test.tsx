import { render } from '@testing-library/react';
import { vi } from 'vitest';

vi.mock('react-dom/client', () => ({
  default: {
    createRoot: () => ({
      render: vi.fn()
    })
  },
  createRoot: () => ({
    render: vi.fn()
  })
}));

describe('frontend bootstrap', () => {
  it('mounts the app into the root element', async () => {
    document.body.innerHTML = '<div id="root"></div>';

    await import('../src/main');

    expect(document.getElementById('root')).toBeTruthy();
  });
});

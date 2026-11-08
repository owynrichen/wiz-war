import { render, screen } from '@testing-library/react';
import App from '../src/App';

describe('App', () => {
  it('renders the project title and local run hint', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Wiz War' })).toBeInTheDocument();
    expect(screen.getByText(/Frontend scaffold is ready/i)).toBeInTheDocument();
  });
});

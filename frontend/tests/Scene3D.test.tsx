import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Scene3D from '../src/components/Scene3D';

describe('Scene3D', () => {
  it('renders a shared scene shell with controls', () => {
    render(
      <Scene3D title="Shared Scene" description="Reusable shell" controls={<button type="button">Action</button>}>
        <div>Scene content</div>
      </Scene3D>
    );

    expect(screen.getByText('Shared Scene')).toBeInTheDocument();
    expect(screen.getByText('Reusable shell')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Action' })).toBeInTheDocument();
    expect(screen.getByText('Scene content')).toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import MetadataEditor, { AssetMetadata } from '../src/components/MetadataEditor';

const asset: AssetMetadata = {
  id: 'asset-1',
  card_id: 'card-1',
  name: 'Original Name',
  school: 'Mentalism',
  cost: 2,
  canonical_text: 'Original text',
  imagePath: 'assets/cards/Mentalism/Original Name.png',
  source: 'demo',
  verified_at: '2026-05-04T00:00:00.000Z',
  manualVerification: {
    verified_by: null,
    verified_at: null,
    notes: null,
    verifyPath: null,
  },
};

describe('MetadataEditor', () => {
  it('updates metadata fields', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MetadataEditor value={asset} onChange={onChange} />);

    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Updated Name');

    expect(onChange).toHaveBeenCalled();
  });
});

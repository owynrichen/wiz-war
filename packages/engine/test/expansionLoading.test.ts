// Expansion code on demand (wiz-war-pjh.5): the core works without it, and loading it readies exactly the schools the
// lobby offers (PLAYABLE_EXPANSION_SCHOOLS).
import { describe, expect, it } from 'vitest';
import { PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS } from '../src/data.js';
import '../src/index.js';

describe('expansion loading', () => {
  it('the full engine readies every playable expansion school, and only those', () => {
    expect([...READY_EXPANSION_SCHOOLS].sort()).toEqual([...PLAYABLE_EXPANSION_SCHOOLS].sort());
  });
});

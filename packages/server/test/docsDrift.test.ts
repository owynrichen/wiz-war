import { describe, expect, it } from 'vitest';
import { checks } from '../../../tools/docs-drift.mjs';

describe('docs drift (tools/docs-drift.mjs)', () => {
  it("the architecture docs' CI, budget, alert, secret, input and env claims match the code", () => {
    expect(checks()).toEqual([]);
  });
});

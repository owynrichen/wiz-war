import { afterEach, describe, expect, it, vi } from 'vitest';
import { postJson } from '../src/errorReporting';

describe('postJson', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends again without keepalive when the keepalive quota refuses the request (wiz-war-tf97)', async () => {
    const calls: boolean[] = [];
    vi.stubGlobal('fetch', (_path: string, init: RequestInit) => {
      calls.push(!!init.keepalive);
      return init.keepalive ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ ok: true });
    });
    expect(await postJson('/api/telemetry/v1/metrics', '{}')).toBe(true);
    expect(calls).toEqual([true, false]);
  });

  it('reports false when both attempts fail', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await postJson('/api/telemetry/v1/metrics', '{}')).toBe(false);
  });
});

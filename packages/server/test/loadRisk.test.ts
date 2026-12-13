import { describe, expect, it } from 'vitest';
import { risk } from '../../../tools/load-risk.mjs';

describe('load test risk (tools/load-risk.mjs)', () => {
  it('runs for the server, the match host, the protocol, the engine and the AI', () => {
    expect(risk(['packages/host/src/matchHost.ts']).reasons).toEqual(['match host']);
    expect(risk(['packages/engine/src/protocol.ts']).reasons).toEqual(['protocol', 'engine']);
    expect(risk(['packages/server/src/server.ts', 'packages/ai/src/index.ts']).reasons).toEqual(['server', 'AI']);
    expect(risk(['package-lock.json']).risky).toBe(true);
  });
  it('skips client, docs and art changes', () => {
    expect(risk(['packages/client/src/Game.tsx', 'docs/perf/README.md', 'assets/models/die.glb', 'packages/server/test/x.test.ts'])).toEqual({ risky: false, reasons: [] });
  });
});

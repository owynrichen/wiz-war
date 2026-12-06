import { describe, expect, it } from 'vitest';
import { startServer } from '../src/server.js';
// @ts-expect-error plain .mjs without types (deploy/k8s/observability/synthetic-probe.mjs)
import { otlpBody, probe } from '../../../deploy/k8s/observability/synthetic-probe.mjs';

// wiz-war-s4v.21.5: the CronJob's synthetic probe

describe('synthetic probe', () => {
  it('passes against a running server, closing the WebSocket cleanly, and reports OTLP gauges', async () => {
    const srv = await startServer(0);
    try {
      const r = await probe(`http://localhost:${srv.port}`);
      for (const k of ['health', 'version', 'websocket']) expect(r[k], k).toMatchObject({ ok: true });
      const body = otlpBody(r, 1_000);
      const names = body.resourceMetrics[0].scopeMetrics[0].metrics.map((m: { name: string }) => m.name);
      expect(names).toEqual(['wizwar.synthetic.duration', 'wizwar.synthetic.success']);
    } finally {
      await srv.close();
    }
  });

  it('fails when nothing is listening', async () => {
    const r = await probe('http://127.0.0.1:9');
    expect(Object.values(r).every((x) => !(x as { ok: boolean }).ok)).toBe(true);
  });
});

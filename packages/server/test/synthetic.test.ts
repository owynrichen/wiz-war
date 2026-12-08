import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { startServer } from '../src/server.js';
// @ts-expect-error plain .mjs without types (deploy/k8s/observability/synthetic-probe.mjs)
import { matchDue, otlpBody, probe } from '../../../deploy/k8s/observability/synthetic-probe.mjs';

// wiz-war-s4v.21.5: the CronJob's synthetic probe

describe('synthetic probe', () => {
  it('passes against a running server, closing the WebSocket cleanly, and reports OTLP gauges', async () => {
    const srv = await startServer(0);
    try {
      const r = await probe(`http://localhost:${srv.port}`);
      for (const k of ['health', 'version', 'websocket']) expect(r[k], k).toMatchObject({ ok: true });
      expect(r.match).toBeUndefined();
      const body = otlpBody(r, 1_000);
      const names = body.resourceMetrics[0].scopeMetrics[0].metrics.map((m: { name: string }) => m.name);
      expect(names).toEqual(['wizwar.synthetic.duration', 'wizwar.synthetic.success']);
    } finally {
      await srv.close();
    }
  });

  it('plays a smoke match when due, through the built-in WebSocket', async () => {
    const srv = await startServer(0);
    try {
      const r = await probe(`http://localhost:${srv.port}`, { match: true, matchTimeoutMs: 30_000 });
      expect(r.match, JSON.stringify(r.match)).toMatchObject({ ok: true });
    } finally {
      await srv.close();
    }
  }, 40_000);

  it('plays the match only on the first run of each window', () => {
    const at = (min: number) => min * 60_000;
    expect(matchDue(60, at(120))).toBe(true);
    expect(matchDue(60, at(124))).toBe(true);
    expect(matchDue(60, at(125))).toBe(false);
    expect(matchDue(0, at(120))).toBe(false);
    expect(matchDue(5, at(7))).toBe(true);
  });

  it("ships an exact copy of scripts/smoke-deploy.mjs in the probe's ConfigMap", () => {
    const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
    expect(read('deploy/k8s/observability/smoke-deploy.mjs'), 'cp scripts/smoke-deploy.mjs deploy/k8s/observability/').toBe(read('scripts/smoke-deploy.mjs'));
  });

  it('fails when nothing is listening', async () => {
    const r = await probe('http://127.0.0.1:9');
    expect(Object.values(r).every((x) => !(x as { ok: boolean }).ok)).toBe(true);
  });
});

import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
// @ts-expect-error plain .mjs without types
import { deepHealth, pickAction, playMatch } from '../../../scripts/smoke-deploy.mjs';
import { startServer } from '../src/server.js';
import { MemoryStore } from '../src/store.js';

// wiz-war-czh.3: the post-deploy smoke match leaves nothing behind
describe('post-deploy smoke test against a live server', () => {
  const store = new MemoryStore();
  const recorded: unknown[] = [];
  const dataDir = mkdtempSync(join(tmpdir(), 'wizwar-smoke-'));
  const probes: string[] = [];
  let srv: Awaited<ReturnType<typeof startServer>>;
  let base = '';
  beforeAll(async () => {
    process.env.PROMETHEUS_METRICS_TOKEN = 'tok';
    srv = await startServer(0, {
      store,
      aiWorkers: 0,
      dataDir,
      analytics: { recordMatch: (r: unknown) => recorded.push(r), noteGuest: () => {} } as never,
      env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318' },
      probeFetch: (async (u: string) => {
        probes.push(String(u));
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });
    base = `http://localhost:${srv.port}`;
  });
  afterAll(async () => {
    delete process.env.PROMETHEUS_METRICS_TOKEN;
    await srv.close();
  });

  it('plays a turn against the AI over a deflated socket, then purges the match and its guest', async () => {
    const r = await playMatch(base, { WebSocketImpl: WebSocket, timeoutMs: 30_000 });
    expect(r).toMatchObject({ ok: true, deflate: true, guest: true, aiReplied: true, left: true });
    expect(r.played).toBeGreaterThan(0);
    await new Promise((ok) => setTimeout(ok, 50));
    expect(store.matches.size).toBe(0);
    expect(recorded).toEqual([]);
    expect(srv.manager.matches.size).toBe(0);
    expect(srv.manager.guests.size).toBe(0);
  }, 40_000);

  it('reports dependencies on /api/health?deep=1 only with the metrics token, without URLs or tokens', async () => {
    const plain = await (await fetch(`${base}/api/health?deep=1`, { headers: { Authorization: 'Bearer nope', 'X-Forwarded-For': '1.2.3.4' } })).json();
    expect(plain.checks).toBeUndefined();
    const deep = await deepHealth(base, 'tok');
    expect(deep.ok).toBe(true);
    expect(deep.checks).toMatchObject({ dataDir: { ok: true }, otel: { ok: true, configured: true }, github: { ok: true, issues: false } });
    expect(JSON.stringify(deep.checks)).not.toMatch(/collector|github\.com|tok/);
    expect(probes.sort()).toEqual(['http://collector:4318/v1/traces', 'https://api.github.com/rate_limit']);
    expect(readdirSync(dataDir)).toEqual([]);
  });
});

describe('pickAction', () => {
  it('ends the move, else draws or passes, never concedes', () => {
    const a = (action: object) => ({ action, label: '', kind: '' });
    expect(pickAction([a({ type: 'move' }), a({ type: 'endMoveCast' })])).toEqual({ type: 'endMoveCast' });
    expect(pickAction([a({ type: 'respond', cardId: 'x' }), a({ type: 'respond', cardId: null })])).toEqual({ type: 'respond', cardId: null });
    expect(pickAction([a({ type: 'concede' })])).toBeNull();
  });
});

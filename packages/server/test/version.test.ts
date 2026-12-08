import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { getVersion } from '../../../scripts/version.mjs';
import { startServer } from '../src/server.js';

describe('version', () => {
  it('derives <pkg>+<commits>.<sha> from git, with overrides and fallbacks', () => {
    expect(getVersion()).toMatch(/^0\.1\.0\+\d+\.[0-9a-f]{7,}$/);
    expect(getVersion(undefined, { APP_VERSION: '2.0.0' })).toBe('2.0.0');
    expect(getVersion(mkdtempSync(join(tmpdir(), 'wizwar-ver-')), {})).toBe('0.0.0+unknown');
  });

  it('is served over HTTP and in the WebSocket welcome', async () => {
    const srv = await startServer(0, { version: '9.8.7+6.abcdef0' });
    try {
      const base = `http://localhost:${srv.port}`;
      expect(await (await fetch(`${base}/api/version`)).json()).toMatchObject({ version: '9.8.7+6.abcdef0' });
      expect((await (await fetch(`${base}/api/health`)).json()).version).toBe('9.8.7+6.abcdef0');
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const welcome = await new Promise<any>((ok) => {
        ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', name: 'V' })));
        ws.on('message', (d) => {
          const m = JSON.parse(String(d));
          if (m.t === 'welcome') ok(m);
        });
      });
      expect(welcome.serverVersion).toBe('9.8.7+6.abcdef0');
      ws.close();
    } finally {
      await srv.close();
    }
  });
});

describe('served client version', () => {
  it('reports the client bundle on disk (null when there is none) and follows rebuilds', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-client-'));
    const srv = await startServer(0, { version: '1.0.0+5.aaaaaaa', clientDir: dir });
    try {
      const get = async () => (await fetch(`http://localhost:${srv.port}/api/version`)).json();
      expect(await get()).toEqual({ version: '1.0.0+5.aaaaaaa', client: null, smokeMatches: true });
      writeFileSync(join(dir, 'version.json'), JSON.stringify({ version: '1.0.0+4.bbbbbbb' }));
      expect((await get()).client).toBe('1.0.0+4.bbbbbbb');
      writeFileSync(join(dir, 'version.json'), JSON.stringify({ version: '1.0.0+5.aaaaaaa' }));
      expect((await get()).client).toBe('1.0.0+5.aaaaaaa');
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const welcome = await new Promise<any>((ok) => {
        ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', name: 'C' })));
        ws.on('message', (d) => {
          const m = JSON.parse(String(d));
          if (m.t === 'welcome') ok(m);
        });
      });
      expect(welcome).toMatchObject({ serverVersion: '1.0.0+5.aaaaaaa', clientVersion: '1.0.0+5.aaaaaaa' });
      ws.close();
    } finally {
      await srv.close();
    }
  });
});

import { describe, expect, it } from 'vitest';
import { collect, formatReport, promQueries, sources } from '../../../tools/perf-report';

// wiz-war-3ot: the weekly real-user performance report (tools/perf-report.ts)

describe('perf report', () => {
  it('reads port-forwards by default, or the Grafana data-source proxy with a token', () => {
    expect(sources({}).prom).toBe('http://localhost:9090');
    const g = sources({ GRAFANA_URL: 'https://g.example/', GRAFANA_TOKEN: 't' });
    expect(g.tempo).toBe('https://g.example/api/datasources/proxy/uid/tempo');
    expect(g.headers.Authorization).toBe('Bearer t');
  });

  it('queries the new context labels over the report window', () => {
    const all = promQueries(7)
      .map((x) => x[2])
      .join('\n');
    expect(all).toContain('wizwar_device_class');
    expect(all).toContain('wizwar_phase');
    expect(all).toContain('[7d]');
  });

  it('collects and formats, and names what is unavailable', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      if (url.includes(':3200')) return new Response('no', { status: 502 });
      if (url.includes('/loki/')) return Response.json({ data: { result: [{ metric: { service_name: 'wizwar-client', event_name: 'wizwar.client.inp.slow' }, value: [0, '3'] }] } });
      return Response.json({ data: { result: [{ metric: { wizwar_device_class: 'phone' }, value: [0, '0.0421'] }] } });
    }) as typeof fetch;
    try {
      const text = formatReport(await collect(7, sources({}), 1_700_000_000_000));
      expect(text).toContain('phone');
      expect(text).toContain('42 ms');
      expect(text).toContain('unavailable: HTTP 502');
      expect(text).toContain('wizwar.client.inp.slow');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

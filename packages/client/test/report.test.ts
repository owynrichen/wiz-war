import { describe, expect, it, vi } from 'vitest';
import { captureConsole, logs, noteError, errors, noteTrace, traces } from '../src/diagnostics';
import { displayInfo, scrubLine } from '../src/report/capture';
import { exploreLinks } from '../src/report/ReportsAdmin';

// wiz-war-3e3.16: what a problem report captures on the client

describe('report diagnostics', () => {
  it('keeps a bounded ring of console output with levels and times', () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    captureConsole();
    for (let i = 0; i < 250; i++) console.debug('line', i);
    console.warn('careful', { a: 1 });
    expect(logs).toHaveLength(200);
    expect(logs.at(-1)).toMatchObject({ level: 'WARN', body: 'careful {"a":1}' });
    expect(logs[0].level).toBe('DEBUG');
    expect(typeof logs[0].t).toBe('number');
    quiet.mockRestore();
  });

  it('keeps recent trace and span ids from traceparents, and errors', () => {
    noteTrace('ws.action', `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01`);
    noteTrace('ws.action', 'garbage');
    noteTrace('ws.unsampled', `00-${'d'.repeat(32)}-${'e'.repeat(16)}-00`);
    expect(traces.some((t) => t.kind === 'ws.unsampled')).toBe(false);
    expect(traces.at(-1)).toMatchObject({ kind: 'ws.action', traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) });
    for (let i = 0; i < 30; i++) noteError(`e${i}`);
    expect(errors).toHaveLength(20);
  });

  it('scrubs ids, addresses, query strings and tokens from log lines, but keeps trace ids', () => {
    const s = scrubLine(`a@b.co g-0123abcd https://x.test/p?token=1 ${'Z'.repeat(48)} trace ${'c'.repeat(32)}`);
    expect(s).toBe(`<email> <guest> https://x.test/p <token> trace ${'c'.repeat(32)}`);
  });

  it('describes the display: sizes, pixel ratio, orientation, visual viewport, PWA mode, input and preferences', () => {
    const queries: Record<string, boolean> = { '(pointer: coarse)': true, '(prefers-reduced-motion: reduce)': true, '(prefers-contrast: more)': true, '(display-mode: standalone)': true };
    const w = {
      innerWidth: 390,
      innerHeight: 844,
      devicePixelRatio: 3,
      screen: { width: 390, height: 844, orientation: { type: 'portrait-primary', angle: 0 } },
      visualViewport: { width: 390, height: 600, scale: 1 },
      navigator: { maxTouchPoints: 5 },
      matchMedia: (q: string) => ({ matches: !!queries[q] }),
    } as unknown as Window;
    expect(displayInfo(w)).toMatchObject({
      'viewport.width': 390,
      'screen.height': 844,
      dpr: 3,
      orientation: 'portrait-primary',
      'orientation.angle': 0,
      'visualViewport.height': 600,
      standalone: true,
      'pointer.coarse': true,
      touchPoints: 5,
      reducedMotion: true,
      contrast: 'more',
    });
  });

  it('builds Grafana Explore links for a trace id only when Grafana is configured', () => {
    expect(exploreLinks({ grafana: null, tempoUid: 'tempo', logsUid: null }, 'a'.repeat(32))).toEqual({});
    const l = exploreLinks({ grafana: 'https://grafana.test/', tempoUid: 'tempo', logsUid: 'loki' }, 'a'.repeat(32));
    expect(l.trace).toMatch(/^https:\/\/grafana\.test\/explore\?/);
    expect(decodeURIComponent(l.trace!)).toContain('"query":"' + 'a'.repeat(32));
    expect(decodeURIComponent(l.logs!)).toContain('"uid":"loki"');
  });
});

// Offline start from the waiting room (GH #315): blank or non-numeric settings fall back to their defaults, an open
// seat in the in-browser host is played by the AI, and a bug inside the host shows its reason.
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, LocalHub, MatchHost, sanitizeSettings } from '../src/index.js';

const make = (opts: Partial<ConstructorParameters<typeof MatchHost>[0]> = {}) => {
  const host = new MatchHost({ send: () => undefined, schedule: () => 0, cancel: () => undefined, aiDelay: 10, ...opts });
  const g = host.authenticate(undefined, 'Ana').guest;
  return { host, g };
};

describe('offline start', () => {
  it('blank or non-numeric numbers fall back to the defaults', () => {
    const s = sanitizeSettings({ reconnectSeconds: '' as never, victoryPoints: NaN, responseSeconds: 'x' as never, turnSeconds: null as never });
    expect(s.reconnectSeconds).toBe(DEFAULT_SETTINGS.reconnectSeconds);
    expect(s.victoryPoints).toBe(DEFAULT_SETTINGS.victoryPoints);
    expect(s.responseSeconds).toBe(DEFAULT_SETTINGS.responseSeconds);
    expect(s.turnSeconds).toBe(0);
  });

  it('starts with an open seat and no AI fill when open seats are AI', () => {
    const { host, g } = make({ openSeatsAreAi: true });
    const m = host.create(g.id, { maxPlayers: 2, aiFill: null });
    host.start(g.id, m.id, 1);
    expect(m.status).toBe('playing');
    expect(m.seats.map((s) => s.kind)).toEqual(['human', 'ai']);
  });

  it('still needs a second player on a server', () => {
    const { host, g } = make();
    const m = host.create(g.id, { maxPlayers: 2, aiFill: null });
    expect(() => host.start(g.id, m.id, 1)).toThrow();
  });

  it('a host fault is reported with its reason', () => {
    const { host, g } = make();
    const hub = new LocalHub(() => host);
    const out: string[] = [];
    const peer = hub.connect((t) => out.push(t));
    peer.receive(JSON.stringify({ t: 'auth', name: 'Ana' }));
    vi.spyOn(host, 'create').mockImplementation(() => {
      throw new TypeError('boom');
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    peer.receive(JSON.stringify({ t: 'create', settings: {} }));
    expect(log).toHaveBeenCalled();
    expect(out.map((x) => JSON.parse(x)).find((x) => x.t === 'error')).toMatchObject({ message: 'Something went wrong: boom', msg: { key: 'server.local-fault' } });
    void g;
  });
});

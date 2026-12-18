import { describe, expect, it } from 'vitest';
import { checkStartup } from '../src/startupGuards.js';

const SECRET = 'x'.repeat(32);
const good = { NODE_ENV: 'production', ANALYTICS_ID_SECRET: SECRET, TRUST_PROXY: '1', TRUSTED_PROXY_CIDRS: '192.168.1.20', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://c:4318' };

describe('production startup guards', () => {
  it('does nothing outside production', () => {
    expect(checkStartup({ E2E_SCENARIO: '{}' })).toEqual({ production: false, errors: [], warnings: [] });
  });
  it('passes a complete production config with no warnings', () => {
    expect(checkStartup(good)).toEqual({ production: true, errors: [], warnings: [] });
  });
  it('treats WIZWAR_ENV=production as production', () => {
    expect(checkStartup({ WIZWAR_ENV: 'production' }).errors.join()).toMatch(/ANALYTICS_ID_SECRET/);
  });
  it('refuses E2E_SCENARIO (T6)', () => {
    expect(checkStartup({ ...good, E2E_SCENARIO: '{"seed":1}' }).errors.join()).toMatch(/E2E_SCENARIO.*T6/);
  });
  it('requires ANALYTICS_ID_SECRET only when analytics is on', () => {
    expect(checkStartup({ ...good, ANALYTICS_ID_SECRET: '' }).errors).toHaveLength(1);
    expect(checkStartup({ ...good, ANALYTICS_ID_SECRET: '', ANALYTICS: '0' }).errors).toEqual([]);
    expect(checkStartup({ ...good, ANALYTICS_ID_SECRET: '', PERSIST: '0' }).errors).toEqual([]);
  });
  it('requires a Prometheus token with PROMETHEUS_METRICS=1', () => {
    expect(checkStartup({ ...good, PROMETHEUS_METRICS: '1' }).errors.join()).toMatch(/PROMETHEUS_METRICS_TOKEN/);
    expect(checkStartup({ ...good, PROMETHEUS_METRICS: '1', PROMETHEUS_METRICS_TOKEN: SECRET }).errors).toEqual([]);
    expect(checkStartup({ ...good, PROMETHEUS_METRICS: '1', PROMETHEUS_METRICS_TOKEN: 'short' }).errors).toHaveLength(1);
  });
  it('refuses a weak ANALYTICS_TOKEN', () => {
    expect(checkStartup({ ...good, ANALYTICS_TOKEN: 'abc' }).errors.join()).toMatch(/ANALYTICS_TOKEN/);
    expect(checkStartup({ ...good, ANALYTICS_TOKEN: SECRET }).errors).toEqual([]);
  });
  it('warns on permissive limits and refuses invalid ones', () => {
    const r = checkStartup({ ...good, NEW_GUESTS_PER_MINUTE: '1000', CONNECTIONS_PER_IP: 'lots', AI_DELAY: '0' });
    expect(r.errors.join()).toMatch(/CONNECTIONS_PER_IP/);
    expect(r.warnings.join()).toMatch(/NEW_GUESTS_PER_MINUTE=1000/);
    expect(r.warnings.join()).toMatch(/AI_DELAY/);
    expect(checkStartup({ ...good, NEW_GUESTS_PER_MINUTE: '5' }).warnings).toEqual([]);
  });
  it('warns when the proxy is trusted without a cloudflared CIDR or edge secret', () => {
    const { TRUSTED_PROXY_CIDRS: _, ...open } = good;
    expect(checkStartup(open).warnings.join()).toMatch(/TRUSTED_PROXY_CIDRS/);
    expect(checkStartup({ ...open, CF_EDGE_SECRET: 'x' }).warnings).toEqual([]);
  });
  it('warns on a relay without a collector, no proxy trust and no persistence', () => {
    const w = checkStartup({ NODE_ENV: 'production', ANALYTICS_ID_SECRET: SECRET, PERSIST: '0' }).warnings.join('\n');
    expect(w).toMatch(/OTEL_EXPORTER/);
    expect(w).toMatch(/TRUST_PROXY/);
    expect(w).toMatch(/PERSIST=0/);
    expect(checkStartup({ ...good, OTEL_EXPORTER_OTLP_ENDPOINT: '', CLIENT_TELEMETRY: '0' }).warnings).toEqual([]);
  });
});

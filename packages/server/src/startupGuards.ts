// Production startup guards (wiz-war-s4v.12, threat T6): with NODE_ENV=production or WIZWAR_ENV=production the server
// refuses to start on settings that must never reach production, and warns on risky ones that are allowed.
// Server logs are English (operator-facing), not player-visible.
import { DEFAULT_LIMITS, type Limits } from './server.js';

export interface StartupCheck {
  production: boolean;
  errors: string[];
  warnings: string[];
}

const LIMIT_ENV: [string, keyof Limits][] = [
  ['NEW_GUESTS_PER_MINUTE', 'newGuestsPerMinute'],
  ['CONNECTIONS_PER_IP', 'connectionsPerIp'],
  ['MATCH_CREATES_PER_MINUTE', 'matchCreatesPerMinute'],
  ['AI_MATCHES_PER_GUEST', 'aiMatchesPerGuest'],
  ['AI_MATCHES_PER_IP', 'aiMatchesPerIp'],
  ['REPORTS_PER_HOUR', 'reportsPerHour'],
];

export const isProduction = (env: NodeJS.ProcessEnv) => env.NODE_ENV === 'production' || env.WIZWAR_ENV === 'production';

export function checkStartup(env: NodeJS.ProcessEnv = process.env): StartupCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = isProduction(env);
  if (!production) return { production, errors, warnings };

  if (env.E2E_SCENARIO) errors.push('E2E_SCENARIO is set: it fixes every match seed and is for tests only (threat T6). Unset it.');
  const analyticsOn = env.PERSIST !== '0' && env.ANALYTICS !== '0';
  if (analyticsOn && !env.ANALYTICS_ID_SECRET) errors.push('ANALYTICS_ID_SECRET is missing while analytics is on. Set it to a random secret (e.g. `openssl rand -hex 32`) or set ANALYTICS=0.');
  if (env.PROMETHEUS_METRICS === '1' && !env.PROMETHEUS_METRICS_TOKEN)
    errors.push('PROMETHEUS_METRICS=1 but PROMETHEUS_METRICS_TOKEN is missing. Set a random token (also in the scrape config) or unset PROMETHEUS_METRICS.');
  if (env.ANALYTICS_TOKEN && env.ANALYTICS_TOKEN.length < 16)
    errors.push('ANALYTICS_TOKEN (enables GET /api/analytics) is shorter than 16 characters. Use a random token or unset it to disable the endpoint.');
  if (env.REPORTS_TOKEN && env.REPORTS_TOKEN.length < 16)
    errors.push('REPORTS_TOKEN (enables the admin problem-report viewer) is shorter than 16 characters. Use a random token or unset it to disable the viewer.');
  if (env.PROMETHEUS_METRICS_TOKEN && env.PROMETHEUS_METRICS_TOKEN.length < 16) errors.push('PROMETHEUS_METRICS_TOKEN is shorter than 16 characters. Use a random token.');

  for (const [name, key] of LIMIT_ENV) {
    const v = env[name];
    if (v === undefined || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) errors.push(`${name}=${v} is not a positive number.`);
    else if (n > DEFAULT_LIMITS[key]) warnings.push(`${name}=${v} is more permissive than the default (${DEFAULT_LIMITS[key]}); test-server rate limits weaken abuse protection.`);
  }
  if (env.AI_DELAY !== undefined && Number(env.AI_DELAY) < 100) warnings.push(`AI_DELAY=${env.AI_DELAY} is very low; AI matches will use more CPU.`);
  const collector = !!(env.OTEL_EXPORTER_OTLP_ENDPOINT || env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT || env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT);
  if (env.CLIENT_TELEMETRY !== '0' && !collector)
    warnings.push('The browser telemetry relay is on but no OTEL_EXPORTER_OTLP_*ENDPOINT is set: client telemetry is accepted and dropped. Set a collector or CLIENT_TELEMETRY=0.');
  if (env.TRUST_PROXY !== '1') warnings.push('TRUST_PROXY is not 1: behind a reverse proxy every player shares the proxy address for rate limits.');
  else if (!env.TRUSTED_PROXY_CIDRS?.trim() && !env.CF_EDGE_SECRET)
    warnings.push('TRUST_PROXY=1 without TRUSTED_PROXY_CIDRS or CF_EDGE_SECRET: Cf-Connecting-Ip is trusted from any client that reaches the proxy, so it can pick its own address for rate limits.');
  if (env.PERSIST === '0') warnings.push('PERSIST=0: matches and guests are lost on restart.');
  return { production, errors, warnings };
}

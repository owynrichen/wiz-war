// Builds a problem report's payload (wiz-war-3e3.16): what the player wrote, the client's state, the recent log ring,
// errors, long frames and trace ids (diagnostics.ts), the display details and a downscaled screenshot. Everything
// here is shown in the form's preview before it is sent.
import { conn, errors, frames, logs, sessionId, traces, where, type Line } from '../diagnostics';
import { lang, registerMessages } from '../i18n';
import enReport from '../../../../data/locales/en.report.json';
import { SETTINGS, getSetting, type SettingKey } from '../settings';
import { deviceContext } from '../telemetry';
import { scrub } from '../telemetryCore';
import { CLIENT_VERSION } from '../version';

// the form's and the viewer's text come with their chunks
registerMessages(enReport);

export type Category = 'gameplay' | 'rules' | 'graphics' | 'performance' | 'audio' | 'connection' | 'text' | 'other';
export const CATEGORIES: Category[] = ['gameplay', 'rules', 'graphics', 'performance', 'audio', 'connection', 'text', 'other'];

const TOKENISH = /\b(?:[0-9a-f]{32,}|[A-Za-z0-9_-]{40,})\b/g;
/** Scrub a log line: ids, e-mail addresses, query strings (telemetryCore) and long token-like strings. */
export const scrubLine = (s: string) => scrub(s).replace(TOKENISH, (m) => (/^[0-9a-f]{32}$/.test(m) ? m : '<token>'));
const lines = (a: Line[]) => a.map((l) => ({ ...l, body: scrubLine(l.body) }));

type Flat = Record<string, string | number | boolean>;

/** The display: viewport, screen, pixel ratio, orientation, safe areas, visual viewport, PWA mode, input and preferences. */
export function displayInfo(w: Window = window): Flat {
  const mq = (q: string) => !!w.matchMedia?.(q).matches;
  const o: Flat = {
    'viewport.width': w.innerWidth,
    'viewport.height': w.innerHeight,
    'screen.width': w.screen?.width ?? 0,
    'screen.height': w.screen?.height ?? 0,
    dpr: Math.round((w.devicePixelRatio || 1) * 100) / 100,
    orientation: w.screen?.orientation?.type ?? (w.innerHeight >= w.innerWidth ? 'portrait' : 'landscape'),
    'orientation.angle': w.screen?.orientation?.angle ?? 0,
    standalone: mq('(display-mode: standalone)') || mq('(display-mode: fullscreen)') || !!(w.navigator as { standalone?: boolean }).standalone,
    'pointer.coarse': mq('(pointer: coarse)'),
    'pointer.fine': mq('(pointer: fine)'),
    hover: mq('(hover: hover)'),
    touchPoints: w.navigator?.maxTouchPoints ?? 0,
    reducedMotion: mq('(prefers-reduced-motion: reduce)'),
    contrast: mq('(prefers-contrast: more)') ? 'more' : mq('(prefers-contrast: less)') ? 'less' : 'no-preference',
    forcedColors: mq('(forced-colors: active)'),
  };
  const vv = w.visualViewport;
  if (vv) Object.assign(o, { 'visualViewport.width': Math.round(vv.width), 'visualViewport.height': Math.round(vv.height), 'visualViewport.scale': Math.round(vv.scale * 100) / 100 });
  try {
    const probe = w.document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    w.document.body.appendChild(probe);
    const cs = w.getComputedStyle(probe);
    for (const side of ['top', 'right', 'bottom', 'left']) o[`safeArea.${side}`] = parseFloat(cs.getPropertyValue(`padding-${side}`)) || 0;
    probe.remove();
  } catch {
    // no layout (tests)
  }
  return o;
}

function gpu(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    // the family only (e.g. "Apple M1", "NVIDIA GeForce"), not driver strings
    return r
      ? r
          .replace(/^ANGLE \(|\)$/g, '')
          .split(/[,(]/)[0]
          .trim()
          .slice(0, 40)
      : gl
        ? 'webgl'
        : 'none';
  } catch {
    return 'unknown';
  }
}

export function settingsSnapshot(): Flat {
  const out: Flat = {};
  for (const k of Object.keys(SETTINGS) as SettingKey[]) {
    const v = getSetting(k);
    if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') out[k] = v;
  }
  return out;
}

/** A JPEG of the board canvases (2D and 3D) composited at their places on the page, at most 1280 px wide. */
export function screenshot(): string | undefined {
  try {
    (window as { __wizwarRender3d?: () => void }).__wizwarRender3d?.();
    const canvases = [...document.querySelectorAll('canvas')].filter((c) => c.width > 0 && c.height > 0 && c.getBoundingClientRect().width > 0);
    if (!canvases.length) return undefined;
    const scale = Math.min(1, 1280 / window.innerWidth);
    const out = document.createElement('canvas');
    out.width = Math.round(window.innerWidth * scale);
    out.height = Math.round(window.innerHeight * scale);
    const g = out.getContext('2d')!;
    g.fillStyle = getComputedStyle(document.body).backgroundColor || 'black';
    g.fillRect(0, 0, out.width, out.height);
    for (const c of canvases) {
      const r = c.getBoundingClientRect();
      g.drawImage(c, r.left * scale, r.top * scale, r.width * scale, r.height * scale);
    }
    return out.toDataURL('image/jpeg', 0.7);
  } catch {
    return undefined;
  }
}

export interface ReportInput {
  category: Category;
  description: string;
  contact?: string;
  screenshot?: string;
}

/** Everything sent apart from what the player types. */
export function collect() {
  const latest = traces[traces.length - 1];
  return {
    client: {
      version: CLIENT_VERSION,
      locale: lang(),
      screen: where.screen ?? 'unknown',
      view3d: !!where.view3d,
      path: location.pathname,
      session: sessionId,
      connection: conn.n,
      gpu: gpu(),
      ...Object.fromEntries(Object.entries(deviceContext()).map(([k, v]) => [k.replace(/^wizwar\./, ''), v])),
      ...Object.fromEntries(Object.entries(displayInfo()).map(([k, v]) => [`display.${k}`, v])),
    } as Flat,
    settings: settingsSnapshot(),
    logs: lines(logs),
    errors: lines(errors),
    frames: [...frames],
    traces: [...traces],
    ...(latest ? { traceId: latest.traceId } : {}),
    ...(where.matchId ? { matchId: where.matchId } : {}),
    ...(where.tutorial ? { tutorial: where.tutorial } : {}),
  };
}

export async function send(input: ReportInput, ctx: ReturnType<typeof collect>): Promise<{ ok: boolean; id?: string; status: number }> {
  const token = localStorage.getItem('wizwar.token');
  try {
    const r = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ...ctx, ...input, ...(input.contact ? {} : { contact: undefined }) }),
    });
    const body = await r.json().catch(() => ({}));
    return { ok: r.ok, id: body.id, status: r.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

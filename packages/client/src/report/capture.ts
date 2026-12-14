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
const MAX_W = 1280;
/** Marks what a screenshot leaves out (the report form's own root). */
export const HIDE_ATTR = 'data-report-hide';

/** Player names (and what the player is typing) in `text` replaced by blocks of the same length. */
export function redactText(text: string, names: string[]): string {
  let out = text;
  for (const n of names) if (n.trim().length > 1) out = out.split(n).join('\u2588'.repeat(n.length));
  return out;
}

/** The visible canvases, copied now: WebGL clears its buffer after each frame, so they are read right after a render. */
function snapCanvases() {
  (window as { __wizwarRender3d?: () => void }).__wizwarRender3d?.();
  const snaps: { c: HTMLCanvasElement; url: string }[] = [];
  for (const c of document.querySelectorAll('canvas'))
    if (c.width > 0 && c.height > 0 && c.getBoundingClientRect().width > 0 && !c.closest(`[${HIDE_ATTR}]`))
      try {
        snaps.push({ c, url: c.toDataURL() });
      } catch {
        // a tainted canvas is left blank
      }
  return snaps;
}

/** Only the canvases (2D and 3D board) at their places: what is sent when the page can't be captured. */
async function canvasShot(snaps: { c: HTMLCanvasElement; url: string }[]): Promise<string | undefined> {
  if (!snaps.length) return undefined;
  const scale = Math.min(1, MAX_W / window.innerWidth);
  const out = document.createElement('canvas');
  out.width = Math.round(window.innerWidth * scale);
  out.height = Math.round(window.innerHeight * scale);
  const g = out.getContext('2d')!;
  g.fillStyle = getComputedStyle(document.body).backgroundColor || 'black';
  g.fillRect(0, 0, out.width, out.height);
  for (const { c, url } of snaps) {
    const r = c.getBoundingClientRect();
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {});
    g.drawImage(img, r.left * scale, r.top * scale, r.width * scale, r.height * scale);
  }
  return out.toDataURL('image/jpeg', 0.7);
}

/** Draws the page's SVG to a JPEG. Safari (and Firefox) may draw an SVG's embedded images only on a later draw, so
 * it is redrawn until it stops changing. modern-screenshot's own fix redraws once per embedded image with a growing
 * pause (100 ms + i), which on a game page (150+ images) took over 30 s on an iPhone (wiz-war-05j).*/
/** Where the page capture is, for the timeout's message. */
let phase = '';

async function rasterize(svg: SVGElement, w: number, h: number): Promise<string> {
  // WebKit often leaves SVG <image>s (the 2D board's sectors, walls, pieces) out of an SVG drawn inside a
  // foreignObject, while it draws HTML <img>s: each becomes an <img> in a foreignObject of the same box
  const XHTML = 'http://www.w3.org/1999/xhtml';
  for (const im of svg.querySelectorAll('foreignObject image')) {
    const href = im.getAttribute('href') ?? im.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!href) continue;
    const fo = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    for (const a of ['x', 'y', 'width', 'height', 'transform', 'class', 'style', 'opacity', 'clip-path', 'mask']) if (im.hasAttribute(a)) fo.setAttribute(a, im.getAttribute(a)!);
    fo.style.overflow = 'visible';
    const pic = document.createElementNS(XHTML, 'img') as HTMLImageElement;
    pic.setAttribute('src', href);
    const fit = (im.getAttribute('preserveAspectRatio') ?? '').startsWith('none') ? 'fill' : 'contain';
    pic.setAttribute('style', `display:block;width:100%;height:100%;object-fit:${fit}`);
    fo.append(pic);
    im.replaceWith(fo);
  }
  const xml = new XMLSerializer().serializeToString(svg).replace(/[\u0000-\u0008\v\f\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '');
  // a data URL: a blob: SVG with a foreignObject taints the canvas in WebKit
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  const scale = Math.min(1, MAX_W / w);
  const out = document.createElement('canvas');
  out.width = Math.round(w * scale);
  out.height = Math.round(h * scale);
  const g = out.getContext('2d')!;
  const bg = getComputedStyle(document.body).backgroundColor || 'black';
  const attempt = async () => {
    const img = new Image();
    img.src = src;
    await img.decode();
    phase = 'redraw';
    let last = '';
    // up to about 2 s, until three draws in a row agree
    for (let i = 0, same = 0; i < 14 && same < 2; i++) {
      g.fillStyle = bg;
      g.fillRect(0, 0, out.width, out.height);
      g.drawImage(img, 0, 0, out.width, out.height);
      const url = out.toDataURL('image/jpeg', 0.7);
      same = url === last ? same + 1 : 0;
      last = url;
      await new Promise((r) => setTimeout(r, 150));
    }
    return last;
  };
  return attempt();
}

/** The whole visible page (DOM, board canvases, tutor bubbles, panels), with player names blocked out and the
 * report form left out; JPEG at most MAX_W wide. Falls back to the canvases alone if the page can't be drawn. */
export async function screenshot(): Promise<string | undefined> {
  const snaps = snapCanvases();
  const t0 = performance.now();
  phase = 'load';
  try {
    // lazy: the capture library loads only when a report is filed
    const { domToForeignObjectSvg } = await import('modern-screenshot');
    const names = (where.names?.() ?? []).filter((n) => n && n.trim().length > 1).sort((a, b) => b.length - a.length);
    // the canvases are cloned from their snapshots, not re-read after the WebGL buffer was cleared
    for (const { c, url } of snaps) Object.defineProperty(c, 'toDataURL', { value: () => url, configurable: true });
    try {
      const w = window.innerWidth;
      const h = window.innerHeight;
      phase = 'clone';
      const shot = domToForeignObjectSvg(document.body, {
        width: w,
        height: h,
        timeout: 5000,
        // the clone keeps the UA's body margin in WebKit
        style: { margin: '0' },
        filter: (n) => !(n instanceof Element && n.hasAttribute(HIDE_ATTR)),
        onCloneEachNode: (n) => {
          // called for elements once their children are cloned (not for text nodes): redact the element's own text
          if (n instanceof Element) for (const c of n.childNodes) if (c.nodeType === Node.TEXT_NODE) c.textContent = redactText(c.textContent ?? '', names);
          if (n instanceof HTMLElement) {
            // typed text (a name field, a chat line) is not shown at all
            if (n instanceof HTMLInputElement && n.type !== 'checkbox' && n.type !== 'radio' && n.type !== 'range')
              n.setAttribute('value', '\u2588'.repeat(Math.min(12, (n.getAttribute('value') ?? '').length)));
            if (n instanceof HTMLTextAreaElement) n.textContent = '';
            for (const a of ['title', 'aria-label', 'alt']) if (n.hasAttribute(a)) n.setAttribute(a, redactText(n.getAttribute(a)!, names));
          }
        },
      }).then((svg) => ((phase = 'draw'), rasterize(svg, w, h)));
      // the phase it stopped in tells a slow page clone (many images to inline) from a slow draw (wiz-war-2pzk)
      // 30 s: CI's software-rendered WebKit takes about 13 s for a game page, so 15 s fell back now and then
      // (wiz-war-2pzk); the form can be filled and sent meanwhile, so waiting longer costs the player nothing
      return await Promise.race([shot, new Promise<never>((_, no) => setTimeout(() => no(new Error(`capture timed out in ${phase} after ${Math.round(performance.now() - t0)} ms`)), 30000))]);
    } finally {
      for (const { c } of snaps) delete (c as { toDataURL?: unknown }).toDataURL;
    }
  } catch (e) {
    console.warn('report: page capture failed, sending the board only', e);
    return canvasShot(snaps).catch(() => undefined);
  }
}

export interface ReportInput {
  category: Category;
  description: string;
  contact?: string;
  screenshot?: string;
  /** images the player attached (prepareAttachment) */
  attachments?: string[];
  /** how much goes on the public GitHub issue (wiz-war-a6k) */
  publish?: 'summary' | 'full';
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

/** `queued`: no network, the report waits in the outbox and goes out when the device is online (specs/017-offline-play). */
export async function send(input: ReportInput, ctx: ReturnType<typeof collect>): Promise<{ ok: boolean; id?: string; status: number; queued?: boolean }> {
  const token = localStorage.getItem('wizwar.token');
  const json = JSON.stringify({ ...ctx, ...input, ...(input.contact ? {} : { contact: undefined }) });
  try {
    const r = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: json,
    });
    const body = await r.json().catch(() => ({}));
    return { ok: r.ok, id: body.id, status: r.status };
  } catch {
    // no network: keep it for later
    const queued = await import('../offline/outbox').then((m) => m.enqueue('report', '/api/reports', json, true).then(() => true)).catch(() => false);
    return { ok: queued, status: 0, queued };
  }
}

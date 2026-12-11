// The one-time "consider 2D" suggestion (wiz-war-egf): 3D is the default board view, and on a device likely to
// struggle with it the player is offered 2D once, before their first match or tutorial. Small on purpose (it is on
// the first screen); the dialog itself loads lazily (ViewHintDialog.tsx).

export const VIEW_KEY = 'wizwar.view';
export const HINT_KEY = 'wizwar.viewHint';

export interface DeviceSignals {
  /** navigator.deviceMemory in GB (Chromium only) */
  memory?: number;
  /** navigator.hardwareConcurrency */
  cores?: number;
  /** navigator.connection.saveData or prefers-reduced-data */
  saveData?: boolean;
  phone?: boolean;
  /** the unmasked WebGL renderer string, when the browser gives it */
  renderer?: string;
}

/** Software renderers and older or low-end mobile and integrated GPUs. */
const WEAK_GPU = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Mali-[4T]\d{2}|Mali-G(31|51|52|57)\b|Adreno \(TM\) [3-5]\d{2}|PowerVR|Intel.*(GMA|HD Graphics( [2-5]\d{2,3})?\b)/i;

/** Why this device is likely to struggle with the 3D board; empty when it isn't. */
export function lowPerfReasons(s: DeviceSignals): string[] {
  const out: string[] = [];
  if (s.renderer && WEAK_GPU.test(s.renderer)) out.push('gpu');
  if (s.memory !== undefined && s.memory <= (s.phone ? 4 : 2)) out.push('memory');
  if (s.cores !== undefined && s.cores <= (s.phone ? 4 : 2)) out.push('cores');
  if (s.saveData) out.push('saveData');
  return out;
}

/** This browser's signals (the GPU from a throwaway WebGL context). */
export function deviceSignals(phone: boolean): DeviceSignals {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const s: DeviceSignals = { memory: nav.deviceMemory, cores: nav.hardwareConcurrency || undefined, phone };
  s.saveData = !!nav.connection?.saveData || matchMedia?.('(prefers-reduced-data: reduce)').matches;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl) s.renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // no WebGL: the 3D board is unavailable anyway
  }
  return s;
}

export interface HintState {
  /** localStorage: the saved view (an explicit choice), and whether the hint was shown */
  view: string | null;
  hint: string | null;
  canUse3D: boolean;
  /** ?deviceTier=low|high (tests): overrides the device check */
  tier: string | null;
  low: () => boolean;
}

/** Offer 2D only once, only on a struggling device, and never over a choice the player already made. */
export function shouldSuggest2D(s: HintState): boolean {
  if (s.hint || s.view === '2d' || s.view === '3d' || !s.canUse3D) return false;
  if (s.tier === 'low') return true;
  if (s.tier === 'high') return false;
  return s.low();
}

export function markHintShown() {
  try {
    localStorage.setItem(HINT_KEY, 'shown');
  } catch {
    // private mode: it may show again
  }
}

// Offered again after the board struggles (wiz-war-iyf): a freeze or a run of slow frames on the 3D board shows a
// small toast that opens the same dialog, if it was never shown. At most once a page, and not again for a few days
// after the toast was dismissed.
export const OFFER_KEY = 'wizwar.viewHintOffer';
export const OFFER_EVERY_MS = 3 * 86_400_000;

export interface OfferState {
  hint: string | null;
  view3d: boolean;
  inGame: boolean;
  /** already offered on this page */
  offered: boolean;
  /** when the toast was last dismissed (ms), from OFFER_KEY */
  last: number;
  now: number;
}

export function shouldOffer2D(s: OfferState): boolean {
  return !s.hint && s.view3d && s.inGame && !s.offered && !(s.now - s.last < OFFER_EVERY_MS);
}

export function offerDismissed(now = Date.now()) {
  try {
    localStorage.setItem(OFFER_KEY, String(now));
  } catch {
    // private mode: it may be offered again
  }
}

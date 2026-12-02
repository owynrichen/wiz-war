// Pure maths for the Library's audio visualisers (wiz-war-nzy.9): waveform peaks, sprite slices, log-frequency bars,
// a small FFT (the spectrum drawn from the clip itself when the live analyser hears nothing, e.g. muted under
// automation) and the reduced-motion choice. No DOM here, so it is unit tested directly.

/** Min and max sample per pixel column, over every channel. */
export interface Peaks {
  min: Float32Array;
  max: Float32Array;
  /** the loudest absolute sample (0..1) */
  peak: number;
}

/** A sprite's [start, length] seconds as a sample range clamped to the buffer. */
export function spriteSlice(sprite: readonly [number, number], sampleRate: number, total: number): [number, number] {
  const a = Math.max(0, Math.min(total, Math.round(sprite[0] * sampleRate)));
  const b = Math.max(a, Math.min(total, Math.round((sprite[0] + sprite[1]) * sampleRate)));
  return [a, b];
}

/** Min/max per column over samples [start, end) of the channels. */
export function extractPeaks(channels: readonly Float32Array[], start: number, end: number, columns: number): Peaks {
  const n = Math.max(1, Math.floor(columns));
  const min = new Float32Array(n);
  const max = new Float32Array(n);
  const len = Math.max(0, end - start);
  let peak = 0;
  for (let c = 0; c < n; c++) {
    const a = start + Math.floor((c * len) / n);
    const b = Math.max(a + 1, start + Math.floor(((c + 1) * len) / n));
    let lo = Infinity;
    let hi = -Infinity;
    for (const ch of channels) {
      for (let i = a; i < b && i < end; i++) {
        const v = ch[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    if (lo === Infinity) lo = hi = 0;
    min[c] = lo;
    max[c] = hi;
    peak = Math.max(peak, Math.abs(lo), Math.abs(hi));
  }
  return { min, max, peak };
}

/** A level 0..1 in dBFS (-Infinity for silence), rounded to one decimal. */
export const toDb = (x: number) => (x > 0 ? Math.round(200 * Math.log10(x)) / 10 : -Infinity);

/**
 * Log-spaced frequency bars: for each, the [first, last] FFT bin it covers (at least one bin each), from fMin to
 * the Nyquist frequency.
 */
export function logBins(bars: number, sampleRate: number, fftSize: number, fMin = 30): [number, number][] {
  const nyquist = sampleRate / 2;
  const bins = fftSize / 2;
  const hz = nyquist / bins;
  const out: [number, number][] = [];
  const ratio = nyquist / fMin;
  for (let i = 0; i < bars; i++) {
    const f0 = fMin * ratio ** (i / bars);
    const f1 = fMin * ratio ** ((i + 1) / bars);
    const a = Math.min(bins - 1, Math.max(1, Math.floor(f0 / hz)));
    const b = Math.min(bins - 1, Math.max(a, Math.ceil(f1 / hz) - 1));
    out.push([a, b]);
  }
  return out;
}

/** Bar heights 0..1 from dB magnitudes per bin: the loudest bin in each bar, mapped from [floor, 0] dB. */
export function barLevels(db: Float32Array, bins: readonly [number, number][], floor = -90): Float32Array {
  const out = new Float32Array(bins.length);
  bins.forEach(([a, b], i) => {
    let m = -Infinity;
    for (let k = a; k <= b; k++) if (db[k] > m) m = db[k];
    out[i] = Math.max(0, Math.min(1, (m - floor) / -floor));
  });
  return out;
}

/** Peak hold: bars jump up and fall back by `fall` per frame. */
export function holdPeaks(held: Float32Array, levels: Float32Array, fall: number) {
  for (let i = 0; i < held.length; i++) held[i] = Math.max(levels[i] ?? 0, held[i] - fall);
}

/** dB magnitudes (fftSize / 2 bins, like AnalyserNode.getFloatFrequencyData) of a Hann-windowed frame at `at`. */
export function spectrumAt(ch: Float32Array, at: number, fftSize: number): Float32Array {
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1));
    re[i] = (ch[at + i] ?? 0) * w;
  }
  fft(re, im);
  const out = new Float32Array(fftSize / 2);
  for (let k = 0; k < out.length; k++) {
    const mag = Math.hypot(re[k], im[k]) / (fftSize / 4);
    out[k] = mag > 0 ? 20 * Math.log10(mag) : -200;
  }
  return out;
}

/** In-place radix-2 FFT (length a power of two). */
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ar = re[i + k + len / 2];
        const ai = im[i + k + len / 2];
        const xr = ar * wr - ai * wi;
        const xi = ar * wi + ai * wr;
        re[i + k + len / 2] = re[i + k] - xr;
        im[i + k + len / 2] = im[i + k] - xi;
        re[i + k] += xr;
        im[i + k] += xi;
      }
    }
  }
}

/** The sample index of the loudest sample in [start, end) of a channel (the reduced-motion snapshot's frame). */
export function loudestAt(ch: Float32Array, start: number, end: number): number {
  let best = start;
  let m = -1;
  for (let i = start; i < end; i += 16) {
    if (Math.abs(ch[i]) > m) {
      m = Math.abs(ch[i]);
      best = i;
    }
  }
  return best;
}

/**
 * What the visualisers do: with reduced motion the spectrum is a static snapshot and the playhead doesn't move (the
 * elapsed time is shown as text); otherwise both animate while playing.
 */
export function vizMode(reducedMotion: boolean): { animate: boolean; spectrum: 'live' | 'static'; elapsedText: boolean } {
  return reducedMotion ? { animate: false, spectrum: 'static', elapsedText: true } : { animate: true, spectrum: 'live', elapsedText: false };
}

/** Playhead seconds into a clip that started at `startedMs`, wrapped for loops; null once a one-shot has ended. */
export function playheadAt(nowMs: number, startedMs: number, offset: number, duration: number, loop: boolean): number | null {
  const t = offset + (nowMs - startedMs) / 1000;
  if (!(duration > 0)) return null;
  if (loop) return ((t % duration) + duration) % duration;
  return t <= duration ? t : null;
}

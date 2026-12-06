// Audio visualisers for the Library and the UI gallery (wiz-war-nzy.9): a clip's waveform (with a playhead,
// click-to-seek for music, loop markers and the loop seam) and a log-frequency spectrum with peak hold. Both are
// decorative canvases (aria-hidden) beside a text alternative (duration and peak level) and keyboard controls. One
// shared rAF loop draws them, only while playing, on screen and with the tab visible. With reduced motion the
// spectrum is a static snapshot and the playhead stays put; the elapsed time is shown as text instead.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { audioReady, getAnalyser, music, musicTime, play, releaseAnalyser, seekMusic, speak, type SpokenLine } from '../index';
import { formatNumber, t } from '../../i18n';
import '../../libraryText';
import { useReducedMotion } from '../../ui/motion';
import { clipPeaks, loadClip, loadVoiceClip, type Clip } from './clips';
import { barLevels, holdPeaks, logBins, loudestAt, playheadAt, spectrumAt, toDb, vizMode } from './dsp';
import { onFrame } from './ticker';
import './viz.css';

const FFT = 2048;
const BARS = 32;
/** The live analyser counts as hearing nothing below this (muted, or between sounds). */
const SILENT_DB = -100;

interface Playing {
  startedMs: number;
  offset: number;
}

type Colours = Record<'emerald' | 'emeraldDark' | 'emeraldLight' | 'gold' | 'goldLight' | 'ink', string>;
function colours(el: Element): Colours {
  const s = getComputedStyle(el);
  // the element's text colour if a token is missing
  const v = (n: string) => s.getPropertyValue(n).trim() || s.color;
  return { emerald: v('--ui-emerald'), emeraldDark: v('--ui-emerald-dark'), emeraldLight: v('--ui-emerald-light'), gold: v('--ui-gold'), goldLight: v('--ui-gold-light'), ink: v('--ui-ink-muted') };
}

/** Sizes a canvas's backing store to its CSS box times the device pixel ratio; calls `redraw` after each change. */
function useHiDpi(ref: RefObject<HTMLCanvasElement | null>, redraw: () => void) {
  const draw = useRef(redraw);
  draw.current = redraw;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(c.clientWidth * dpr));
      const h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w) c.width = w;
      if (c.height !== h) c.height = h;
      draw.current();
    };
    fit();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    ro?.observe(c);
    return () => ro?.disconnect();
  }, [ref]);
}

function drawWaveform(c: HTMLCanvasElement, clip: Clip, at: number | null) {
  const g = c.getContext('2d');
  if (!g) return;
  const col = colours(c);
  const { width: w, height: h } = c;
  g.clearRect(0, 0, w, h);
  const p = clipPeaks(clip, w);
  const mid = h / 2;
  const scale = (h / 2) * 0.92;
  // the loop seam: the crossfaded stretch before the loop point
  if (clip.loop && clip.loop.seam > 0) {
    g.globalAlpha = 0.25;
    g.fillStyle = col.gold;
    const x0 = (w * (clip.loop.end - clip.loop.seam)) / clip.duration;
    g.fillRect(x0, 0, w - x0, h);
  }
  g.globalAlpha = 1;
  const played = at == null ? 0 : Math.round((w * at) / clip.duration);
  for (let x = 0; x < w; x++) {
    g.fillStyle = x < played ? col.gold : col.emerald;
    const y0 = mid - p.max[x] * scale;
    const y1 = mid - p.min[x] * scale;
    g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
  if (clip.loop) {
    const dpr = window.devicePixelRatio || 1;
    g.fillStyle = col.goldLight;
    for (const s of [clip.loop.start, clip.loop.end]) {
      const x = Math.min(w - 2 * dpr, Math.max(0, (w * s) / clip.duration - dpr));
      g.fillRect(x, 0, 2 * dpr, h);
    }
  }
  if (at != null) {
    g.fillStyle = col.ink;
    g.fillRect(Math.min(w - 1, played), 0, Math.max(1, window.devicePixelRatio || 1), h);
  }
}

function drawBars(c: HTMLCanvasElement, levels: Float32Array, held: Float32Array | null, dim: boolean) {
  const g = c.getContext('2d');
  if (!g) return;
  const col = colours(c);
  const { width: w, height: h } = c;
  g.clearRect(0, 0, w, h);
  const bw = w / levels.length;
  const grad = g.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, col.emeraldDark);
  grad.addColorStop(0.6, col.emerald);
  grad.addColorStop(1, col.emeraldLight);
  g.globalAlpha = dim ? 0.55 : 1;
  g.fillStyle = grad;
  levels.forEach((v, i) => {
    const bh = Math.max(1, v * h);
    g.fillRect(i * bw + bw * 0.12, h - bh, bw * 0.76, bh);
  });
  if (held) {
    g.fillStyle = col.gold;
    const cap = Math.max(1, Math.round(h / 40));
    held.forEach((v, i) => v > 0 && g.fillRect(i * bw + bw * 0.12, h - v * h - cap, bw * 0.76, cap));
  }
  g.globalAlpha = 1;
}

/** Bars from the clip itself at sample `at` (a 2048-sample frame of the first channel). */
function clipBars(clip: Clip, at: number) {
  const db = spectrumAt(clip.buffer.getChannelData(0), Math.min(clip.end - FFT, Math.max(clip.start, at)), FFT);
  return barLevels(db, logBins(BARS, clip.buffer.sampleRate, FFT));
}

const fmtSecs = (s: number) => formatNumber(s < 1 ? Math.round(s * 100) / 100 : Math.round(s * 10) / 10);

export interface SoundPreviewProps {
  /** a sprite id, or a music track id with `music` */
  id: string;
  /** the play button's text */
  label: ReactNode;
  music?: boolean;
  /** extra controls after the play button (the tension toggle) */
  children?: ReactNode;
  /** a voiced line's files (with `id` naming it): played with speak() on the voice bus, with play/stop and replay */
  voice?: Partial<Record<'webm' | 'm4a', string>>;
  /** called when playback starts (with the playhead in seconds, null once ended) and with null when it stops */
  onPlayback?: (position: (() => number | null) | null) => void;
}

/** A play button, the clip's waveform and the live spectrum of what's playing. */
export function SoundPreview({ id, label, music: isMusic = false, children, voice, onPlayback }: SoundPreviewProps) {
  const reduced = useReducedMotion();
  const mode = vizMode(reduced);
  const root = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const spec = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [clip, setClip] = useState<Clip | null>(null);
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const held = useRef<Float32Array | null>(null);
  const spoken = useRef<SpokenLine | null>(null);
  const bus = isMusic ? 'music' : voice ? 'voice' : 'master';

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (typeof IntersectionObserver !== 'function') return setVisible(true);
    const io = new IntersectionObserver((es) => setVisible(es.some((e) => e.isIntersecting)));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || clip?.id === id) return;
    let live = true;
    void (voice ? loadVoiceClip(id, voice) : loadClip(id)).then((c) => live && setClip(c));
    return () => {
      live = false;
    };
  }, [visible, id, clip, voice]);

  // music: stop the track when leaving it
  useEffect(() => (isMusic ? () => music.stop() : undefined), [id, isMusic]);
  // a voiced line: stop it when leaving it
  useEffect(() => (voice ? () => spoken.current?.stop() : undefined), [id, voice]);

  /** Seconds into the clip now, or null when not playing. */
  const position = useCallback(
    (now: number): number | null => {
      if (!playing || !clip) return null;
      const m = isMusic ? musicTime() : null;
      if (m && m.id === id && Number.isFinite(m.t)) return Math.min(m.t, clip.duration);
      // a voiced line: the speak() handle's clock (silent under automation and when muted: the wall clock instead)
      const v = voice ? (spoken.current?.time() ?? null) : null;
      if (v !== null) return v < clip.duration ? v : null;
      return playheadAt(now, playing.startedMs, playing.offset, clip.duration, !!clip.loop);
    },
    [playing, clip, id, isMusic, voice],
  );

  const drawStatic = useCallback(() => {
    if (!clip) return;
    if (wave.current) drawWaveform(wave.current, clip, mode.animate ? null : playing ? playing.offset : null);
    if (spec.current) drawBars(spec.current, clipBars(clip, loudestAt(clip.buffer.getChannelData(0), clip.start, clip.end) - FFT / 2), null, !playing);
  }, [clip, playing, mode.animate]);
  useHiDpi(wave, drawStatic);
  useHiDpi(spec, drawStatic);
  useEffect(drawStatic, [drawStatic]);

  // one-shots end on their own
  useEffect(() => {
    if (!playing || !clip || clip.loop) return;
    const left = clip.duration - playing.offset - (performance.now() - playing.startedMs) / 1000;
    const timer = setTimeout(() => setPlaying(null), Math.max(0, left * 1000) + 50);
    return () => clearTimeout(timer);
  }, [playing, clip]);

  // tell the owner (the Library's guide) when playback starts and stops
  const report = useRef(onPlayback);
  report.current = onPlayback;
  useEffect(() => {
    if (!report.current) return;
    report.current(playing ? () => position(performance.now()) : null);
  }, [playing, position]);

  // the animation: only while playing, on screen, and motion allowed
  useEffect(() => {
    if (!playing || !clip || !visible || !mode.animate) return;
    const analyser = getAnalyser(bus);
    const db = analyser ? new Float32Array(analyser.frequencyBinCount) : null;
    const bins = analyser ? logBins(BARS, analyser.context.sampleRate, analyser.fftSize) : null;
    held.current = new Float32Array(BARS);
    const stop = onFrame((now) => {
      const at = position(now);
      if (wave.current) drawWaveform(wave.current, clip, at);
      if (!spec.current || at == null) return;
      let levels: Float32Array | null = null;
      if (analyser && db && bins) {
        analyser.getFloatFrequencyData(db);
        if (db.some((v) => v > SILENT_DB)) levels = barLevels(db, bins);
      }
      // nothing heard (muted, automation): draw the clip's own spectrum at the playhead
      levels ??= clipBars(clip, clip.start + Math.round(at * clip.buffer.sampleRate) - FFT / 2);
      holdPeaks(held.current!, levels, 0.012);
      drawBars(spec.current, levels, held.current, false);
    });
    return () => {
      stop();
      if (analyser) releaseAnalyser(bus);
      drawStatic();
    };
  }, [playing, clip, visible, mode.animate, bus, position, drawStatic]);

  // reduced motion: the elapsed time as text instead of a moving playhead
  useEffect(() => {
    if (!playing || !mode.elapsedText) return;
    const tick = () => setElapsed(position(performance.now()) ?? 0);
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [playing, mode.elapsedText, position]);

  const start = (offset = 0) => {
    setPlaying({ startedMs: performance.now(), offset });
    if (voice) {
      spoken.current?.stop();
      spoken.current = null;
    }
    void audioReady().then(async () => {
      if (voice) {
        const h = await speak(voice);
        spoken.current = h;
        return;
      }
      if (!isMusic) return play(id);
      music.play(id, { fade: 0.3 });
      if (offset) seekMusic(offset);
    });
  };
  const toggle = () => {
    if (isMusic && playing) {
      music.stop();
      setPlaying(null);
    } else if (voice && playing) {
      spoken.current?.stop();
      spoken.current = null;
      setPlaying(null);
    } else start();
  };
  const seek = (t: number) => {
    if (!clip) return;
    const x = Math.max(0, Math.min(clip.duration - 0.01, t));
    if (!isMusic) return start();
    if (playing) {
      seekMusic(x);
      setPlaying({ startedMs: performance.now(), offset: x });
    } else start(x);
  };
  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (!clip) return;
    const r = e.currentTarget.getBoundingClientRect();
    let f = (e.clientX - r.left) / r.width;
    if (getComputedStyle(e.currentTarget).direction === 'rtl') f = 1 - f;
    seek(f * clip.duration);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!clip) return;
    const now = position(performance.now()) ?? playing?.offset ?? 0;
    const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
    if (step != null) seek(now + step);
    else if (e.key === 'Home') seek(0);
    else if (e.key === 'End') seek(clip.duration - 5);
    else return;
    e.preventDefault();
  };

  const peak = clip ? toDb(clipPeaks(clip, 256).peak) : null;
  const summary = clip ? t(clip.loop ? 'ui.audioViz.summaryLoop' : 'ui.audioViz.summary', { duration: fmtSecs(clip.duration), peak: formatNumber(peak!) }) : t('ui.audioViz.loading');
  const playLabel = isMusic || voice ? (playing ? `■ ${t('library.musicStop')}` : `▶ ${t('library.musicPlay')}`) : label;
  const canvases = (
    <>
      <canvas ref={wave} className="sound-viz-wave" aria-hidden="true" />
      <canvas ref={spec} className="sound-viz-spectrum" aria-hidden="true" />
    </>
  );
  return (
    <div ref={root} className="sound-viz" data-playing={playing ? '' : undefined} data-ready={clip ? '' : undefined}>
      <div className="sound-viz-controls">
        <button type="button" className="small" aria-pressed={isMusic || voice ? !!playing : undefined} onClick={toggle}>
          {playLabel}
        </button>
        {voice && (
          <button type="button" className="small" onClick={() => start()}>
            ↺ {t('library.voice.replay')}
          </button>
        )}
        {children}
      </div>
      {isMusic ? (
        <div
          className="sound-viz-canvases"
          role="slider"
          tabIndex={0}
          aria-label={t('ui.audioViz.seek', { name: typeof label === 'string' ? label : id })}
          aria-valuemin={0}
          aria-valuemax={clip ? Math.round(clip.duration) : 0}
          aria-valuenow={Math.round(playing ? (mode.elapsedText ? elapsed : playing.offset) : 0)}
          aria-valuetext={t('ui.audioViz.elapsed', { elapsed: fmtSecs(playing ? elapsed : 0), duration: fmtSecs(clip?.duration ?? 0) })}
          onPointerDown={onPointer}
          onKeyDown={onKey}
        >
          {canvases}
        </div>
      ) : (
        // one-shots replay on click; the play button is the keyboard control
        <div className="sound-viz-canvases" onPointerDown={() => start()}>
          {canvases}
        </div>
      )}
      <p className="sound-viz-text muted">
        {summary}
        {mode.elapsedText && playing && clip && <> · {t('ui.audioViz.elapsed', { elapsed: fmtSecs(elapsed), duration: fmtSecs(clip.duration) })}</>}
      </p>
    </div>
  );
}

export default SoundPreview;

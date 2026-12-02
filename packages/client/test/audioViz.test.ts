import { describe, expect, it } from 'vitest';
import { barLevels, extractPeaks, holdPeaks, logBins, playheadAt, spectrumAt, spriteSlice, toDb, vizMode } from '../src/audio/viz/dsp';

describe('audio visualisers (wiz-war-nzy.9)', () => {
  it('extracts min/max per column over every channel', () => {
    const a = new Float32Array([0, 0.5, -0.25, 0.1, 0, -1, 0.2, 0.3]);
    const b = new Float32Array([0, 0.6, 0, 0, 0, 0, 0, 0]);
    const p = extractPeaks([a, b], 0, 8, 4);
    expect([...p.max].map((x) => +x.toFixed(3))).toEqual([0.6, 0.1, 0, 0.3]);
    expect([...p.min].map((x) => +x.toFixed(3))).toEqual([0, -0.25, -1, 0]);
    expect(p.peak).toBe(1);
    // a slice, with more columns than samples: every column still covers a sample
    const q = extractPeaks([a], 4, 6, 4);
    expect(q.min.length).toBe(4);
    expect(Math.min(...q.min)).toBe(-1);
    expect(extractPeaks([a], 3, 3, 2).peak).toBe(0);
  });

  it('maps sprite offsets to sample ranges, clamped to the sheet', () => {
    expect(spriteSlice([0.5, 0.25], 48000, 96000)).toEqual([24000, 36000]);
    expect(spriteSlice([1.9, 0.5], 48000, 96000)).toEqual([91200, 96000]);
    expect(spriteSlice([3, 1], 48000, 96000)).toEqual([96000, 96000]);
  });

  it('spaces spectrum bars logarithmically across the FFT bins', () => {
    const bins = logBins(32, 48000, 2048);
    expect(bins.length).toBe(32);
    expect(bins[0][0]).toBe(1);
    expect(bins[31][1]).toBe(1023);
    for (let i = 1; i < bins.length; i++) expect(bins[i][0]).toBeGreaterThanOrEqual(bins[i - 1][0]);
    // low bars are narrow, high bars wide
    expect(bins[31][1] - bins[31][0]).toBeGreaterThan(bins[4][1] - bins[4][0]);
    // a 1 kHz tone lights the bar containing 1 kHz
    const sr = 48000;
    const tone = Float32Array.from({ length: 4096 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / sr));
    const levels = barLevels(spectrumAt(tone, 0, 2048), bins);
    const bin = Math.round(1000 / (sr / 2048));
    const loud = levels.indexOf(Math.max(...levels));
    expect(bins[loud][0] <= bin && bin <= bins[loud][1]).toBe(true);
  });

  it('holds peaks and lets them fall', () => {
    const held = new Float32Array([0.5, 0]);
    holdPeaks(held, new Float32Array([0.2, 0.8]), 0.1);
    expect([...held].map((x) => +x.toFixed(2))).toEqual([0.4, 0.8]);
  });

  it('reduced motion: a static spectrum and the elapsed time as text, no moving playhead', () => {
    expect(vizMode(true)).toEqual({ animate: false, spectrum: 'static', elapsedText: true });
    expect(vizMode(false)).toEqual({ animate: true, spectrum: 'live', elapsedText: false });
  });

  it('places the playhead, wrapping loops and ending one-shots', () => {
    expect(playheadAt(1500, 1000, 0, 2, false)).toBe(0.5);
    expect(playheadAt(4000, 1000, 0, 2, false)).toBeNull();
    expect(playheadAt(4000, 1000, 0.5, 2, true)).toBeCloseTo(1.5);
    expect(toDb(0.5)).toBe(-6);
    expect(toDb(0)).toBe(-Infinity);
  });
});

// The Workshop's colour checks and the paintings grouped by effect (specs/016-workshop-improvements WS-3).
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, FX_KINDS, FX_PALETTE } from '@wizwar/engine';
import { colorWarnings, effectOfIllustration, ILLUSTRATIONS_BY_EFFECT } from '../src/workshop/fxChoices';
import en from '../../../data/locales/en.fx.json';

describe('look-in-play choices', () => {
  it('every palette colour is safe: readable on the board and under colour-blindness', () => {
    for (const [id, hex] of Object.entries(FX_PALETTE)) expect(colorWarnings(hex), id).toEqual([]);
  });

  it('warns about a dark colour and a colour lost to colour-blindness', () => {
    expect(colorWarnings('#202020')).toEqual(['lowContrast']);
    expect(colorWarnings('#3b3a36')).toEqual(['lowContrast']);
    expect(colorWarnings('#ffffff')).toEqual([]);
    expect(colorWarnings('#d40000')).toContain('lowContrast');
  });

  it('every effect but none has stand-in paintings that exist', () => {
    const paintings = new Set(ALL_CARDS.map((c) => c.illustration));
    for (const k of FX_KINDS.filter((x) => x !== 'none')) {
      const list = ILLUSTRATIONS_BY_EFFECT[k];
      expect(list.length, k).toBeGreaterThanOrEqual(2);
      // a base card's painting, or a generic one with its own name (wiz-war-1ve4.1)
      for (const p of list) expect(paintings.has(p) || !!(en as Record<string, string>)[`fx.art.${p}`], p).toBe(true);
    }
    expect(effectOfIllustration('Mental Force')).toBe('beam');
  });

  it('every choice has its text', () => {
    const keys = en as Record<string, string>;
    for (const k of FX_KINDS) expect(keys[`fx.effect.${k}`], k).toBeTruthy();
    for (const p of Object.keys(FX_PALETTE)) expect(keys[`fx.palette.${p}`], p).toBeTruthy();
  });
});

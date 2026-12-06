// About & Credits (wiz-war-d05): every licensed asset in the art manifest is credited, and data/credits.json is current.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import manifest from '../../../data/art/manifest.json';
import enCredits from '../../../data/locales/en.credits.json';
import { CREDITS, creditedIds } from '../src/creditsData';
import { hasKey, registerMessages } from '../src/i18n';

describe('credits', () => {
  it('names every manifest asset that carries a licence', () => {
    const credited = creditedIds();
    const licensed = (manifest.entries as { id: string; licence?: string }[]).filter((e) => e.licence);
    expect(licensed.length).toBeGreaterThan(0);
    expect(licensed.filter((e) => !credited.has(e.id)).map((e) => e.id)).toEqual([]);
  });

  it('lists fonts and runtime packages with licences', () => {
    expect(CREDITS.fonts.length).toBeGreaterThanOrEqual(2);
    expect(CREDITS.packages.map((p) => p.name)).toContain('react');
    expect(CREDITS.packages.every((p) => p.licence)).toBe(true);
  });

  it('data/credits.json matches tools/credits.mjs', () => {
    execFileSync(process.execPath, [new URL('../../../tools/credits.mjs', import.meta.url).pathname, '--check']);
  });

  it('has its text', () => {
    registerMessages(enCredits);
    for (const k of ['credits.title', 'credits.fan.body', 'credits.game.design', 'app.credits', 'app.creditLine']) expect(hasKey(k)).toBe(true);
  });
});

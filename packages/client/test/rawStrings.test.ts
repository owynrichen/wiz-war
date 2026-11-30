// specs/005-localization FR-007: player-visible text in components goes through t(), never raw English.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../src');

/** Text that is fine to leave as is: symbols, numbers, units and ids that read the same in every language. */
const ALLOWED = /^[\s\d★♥⏱⏮⏭⏸▶◀|✕✓⌛∞†·×—–:/().,{}#%+-]*$|^(2D|3D|Wiz-War|v)$/;

/** Raw text a component would show: JSX text between tags, and string-literal text attributes. */
export function rawStrings(source: string): string[] {
  const out: string[] = [];
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const line of code.split('\n')) {
    if (line.includes('i18n-ignore')) continue;
    for (const m of line.matchAll(/\b(title|aria-label|alt|placeholder|label)="([^"]*)"/g)) if (/[A-Za-z]{2,}/.test(m[2])) out.push(m[0]);
  }
  // JSX text: between a tag's end (>) and the next tag or expression, across lines
  for (const m of code.matchAll(/>([^<>{}]+)(?=[<{])/g)) {
    const text = m[1].trim();
    if (!text || ALLOWED.test(text) || !/[A-Za-z]{2,}/.test(text)) continue;
    // skip code that only looks like text (arrow functions, generics, comparisons)
    if (/=>|[;=&|]|\)\s*$|^\(|^[a-z]+\.[a-z]|[\w?.]\(|\bt\(|\$|\bnew \w|\): /i.test(text)) continue;
    out.push(text);
  }
  return out;
}

describe('no raw player-visible English in components', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
  for (const f of files)
    it(f, () => {
      expect(rawStrings(readFileSync(join(SRC, f), 'utf8'))).toEqual([]);
    });

  it('catches raw text and attributes', () => {
    expect(rawStrings('<p className="x">Hello there</p>')).toEqual(['Hello there']);
    expect(rawStrings('<button title="Close it">{t("a")}</button>')).toEqual(['title="Close it"']);
    expect(rawStrings('<p>{t("a")} · ★</p>')).toEqual([]);
  });
});

// axe nested-interactive and label-content-name-mismatch on the 2D board and the rules figures (wiz-war-nhll.4.6,
// found by the client chaos test in WebKit).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = (f: string) => readFileSync(join(__dirname, '../src', f), 'utf8');

describe('2D board accessibility', () => {
  const board = src('Board.tsx');
  it('the board is a group: an image may not contain its buttons', () => {
    const svg = board.slice(board.indexOf('<svg\n      ref={svgRef}'), board.indexOf('data-spinning'));
    expect(svg).toContain('role="group"');
    expect(svg).not.toContain('role="img"');
  });
  it('the stand-in initial on a wizard or creature token is hidden from assistive tech (the button names it)', () => {
    const initials = board.match(/<text [^>]*className="wiz-initial"[^>]*>/g) ?? [];
    expect(initials.length).toBeGreaterThan(0);
    for (const t of initials) expect(t).toContain('aria-hidden="true"');
  });
  it('a rules figure that draws the board is an inert picture', () => {
    expect(src('RulesFigures.tsx')).toMatch(/role="img" aria-label=\{t\(`rules\.fig\.board\.\$\{id\}\.alt`\)\} inert>/);
  });
});

describe('Library game data', () => {
  it('is readable (light text on its dark box) and reachable by keyboard when it scrolls', () => {
    const css = src('library.css');
    expect(css.slice(css.indexOf('.library-data {'))).toMatch(/\.library-data \{[^}]*color: var\(--ui-parchment\)/);
    expect(src('Library.tsx')).toMatch(/<pre className="library-data" tabIndex=\{0\}/);
  });
});

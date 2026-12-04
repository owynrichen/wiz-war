import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../src/server.js';

const DIR = join(REPO_ROOT, 'docs/architecture');
const docs = readdirSync(DIR).filter((f) => f.endsWith('.md'));
// No lightweight full parser exists for these diagram types (@mermaid-js/parser covers only pie, gitGraph and a few
// others; mermaid itself needs a DOM), so this is a structural lint for the mistakes that break rendering. Validate
// for real with `npx -y -p @mermaid-js/mermaid-cli mmdc -i <file> -o <tmp>`.
function lintMermaid(src: string): string[] {
  const problems: string[] = [];
  const lines = src.trim().split('\n');
  const kind = lines[0].trim().split(/\s/)[0];
  lines.slice(1).forEach((raw, i) => {
    const line = raw.replace(/%%.*$/, '');
    const n = i + 2;
    if ((line.match(/"/g) ?? []).length % 2) problems.push(`line ${n}: unbalanced quotes`);
    if (kind === 'flowchart' || kind === 'graph') {
      // brackets outside quoted labels must balance on each line
      const bare = line.replace(/"[^"]*"/g, '""');
      for (const [o, c] of [
        ['[', ']'],
        ['(', ')'],
        ['{', '}'],
      ])
        if (bare.split(o).length !== bare.split(c).length) problems.push(`line ${n}: unbalanced ${o}${c}`);
      // special characters inside an unquoted node label
      for (const m of bare.matchAll(/\w[[({]+([^\])}"]*)[\])}]+/g)) if (/[@;]/.test(m[1])) problems.push(`line ${n}: quote the label "${m[1]}"`);
    }
    if (kind === 'sequenceDiagram' && /^\s*Note\b/i.test(line) && line.includes(';')) problems.push(`line ${n}: semicolon in a note`);
  });
  return problems;
}

const DIAGRAMS = /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|C4\w+|gantt|journey|mindmap|timeline)\b/;

describe('mermaid lint', () => {
  it('catches unbalanced brackets, unquoted special labels and semicolons in notes', () => {
    expect(lintMermaid('flowchart TD\n  a[x --> b')).not.toEqual([]);
    expect(lintMermaid('flowchart TD\n  a[mail@host] --> b')).not.toEqual([]);
    expect(lintMermaid('flowchart TD\n  a["mail@host (x)"] --> b')).toEqual([]);
    expect(lintMermaid('sequenceDiagram\n  Note over A: one; two')).not.toEqual([]);
  });
});

describe('architecture docs (wiz-war-etf.7)', () => {
  it('has docs', () => expect(docs).toContain('README.md'));

  for (const f of docs) {
    const text = readFileSync(join(DIR, f), 'utf8');

    it(`${f}: relative links resolve`, () => {
      const broken = [...text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)]
        .map((m) => m[1])
        .filter((l) => !/^[a-z]+:/.test(l))
        .filter((l) => !existsSync(resolve(dirname(join(DIR, f)), l)));
      expect(broken).toEqual([]);
    });

    it(`${f}: mermaid blocks start with a known diagram type and pass the lint`, () => {
      for (const m of text.matchAll(/```mermaid\n([\s\S]*?)```/g)) {
        expect(m[1].trim()).toMatch(DIAGRAMS);
        expect(lintMermaid(m[1])).toEqual([]);
      }
    });

    it(`${f}: has a "Last reviewed:" date`, () => expect(text).toMatch(/^Last reviewed: \d{4}-\d{2}-\d{2}$/m));

    it(`${f}: repo paths in backticks exist`, () => {
      const missing = [...text.matchAll(/`((?:packages|tools|data|docs|deploy|specs|assets|\.github)\/[^`\s]*)`/g)]
        .map((m) => m[1])
        .filter((p) => !/[<>*{}|…]/.test(p) && !/\/dist(\/|$)/.test(p)) // build output isn't in a fresh checkout
        .filter((p) => !existsSync(join(REPO_ROOT, p)));
      expect(missing).toEqual([]);
    });
  }
  it('README links every page', () => {
    const readme = readFileSync(join(DIR, 'README.md'), 'utf8');
    expect(docs.filter((f) => f !== 'README.md' && !readme.includes(`](${f})`))).toEqual([]);
  });
});

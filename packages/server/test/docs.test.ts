import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../src/server.js';

const DIR = join(REPO_ROOT, 'docs/architecture');
const docs = readdirSync(DIR).filter((f) => f.endsWith('.md'));
const DIAGRAMS = /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|C4\w+|gantt|journey|mindmap|timeline)\b/;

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

    it(`${f}: mermaid blocks start with a known diagram type`, () => {
      for (const m of text.matchAll(/```mermaid\n([\s\S]*?)```/g)) expect(m[1].trim()).toMatch(DIAGRAMS);
    });
  }
});

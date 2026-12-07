import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// .trivyignore.yaml (wiz-war-czh.14): every exception has a reason and expires within 90 days
describe('image scan exceptions (.trivyignore.yaml)', () => {
  const text = readFileSync(join(__dirname, '../../../.trivyignore.yaml'), 'utf8');
  const body = text
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('#'))
    .join('\n');
  const entries = body.split(/\n\s*- id:/).slice(1);

  it('gives each entry a statement and an expired_at at most 90 days out', () => {
    for (const e of entries) {
      const id = e.split('\n')[0].trim();
      expect(e, id).toMatch(/statement:\s*\S/);
      const at = /expired_at:\s*(\d{4}-\d{2}-\d{2})/.exec(e)?.[1];
      expect(at, `${id} expired_at`).toBeTruthy();
      expect(Date.parse(at!) - Date.now(), `${id} expires within 90 days`).toBeLessThanOrEqual(90 * 864e5);
    }
  });

  it('has only vulnerability exceptions', () => {
    expect(body).toMatch(/^vulnerabilities:/m);
    expect(body).not.toMatch(/^(misconfigurations|secrets|licenses):/m);
  });
});

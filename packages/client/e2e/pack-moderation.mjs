// Card pack moderation (specs/012-card-creator phase 5): a player publishes a pack and reports it; the admin viewer
// (/?reports with REPORTS_TOKEN, Card packs tab) lists it with its report, previews its cards, hides it (the code
// stops resolving), and the audit log shows each step; axe finds nothing. Starts its own server with a temporary
// DATA_DIR (the built client must exist: npm run build). SHOTS=dir saves screenshots.
// Usage: node packages/client/e2e/pack-moderation.mjs
import AxeBuilder from '@axe-core/playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('../../..', import.meta.url).pathname;
const port = 4500 + Math.floor(Math.random() * 400);
const dataDir = mkdtempSync(join(tmpdir(), 'wizwar-e2e-packmod-'));
const TOKEN = 'e2e-moderation-token-0123456789';
const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
  cwd: root,
  stdio: 'ignore',
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, AI_DELAY: '100', REPORTS_TOKEN: TOKEN, ANALYTICS: '0' },
});
const base = `http://localhost:${port}`;
const shots = process.env.SHOTS;
const errors = [];
let browser;
const done = async (code) => {
  server.kill();
  await browser?.close();
  rmSync(dataDir, { recursive: true, force: true });
  process.exit(code);
};
for (let i = 0; i < 60; i++) {
  if (
    await fetch(`${base}/api/health`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  await new Promise((r) => setTimeout(r, 500));
}
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};

try {
  browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.on('pageerror', (e) => /Transition was (skipped|aborted)/.test(e.message) || errors.push(e.message));
  await page.goto(`${base}/?view=2d`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 20000 });
  let code = '';
  await check('publish and report a pack', async () => {
    code = await page.evaluate(async () => {
      const token = localStorage.getItem('wizwar.token');
      const card = {
        schema: 'wizwar-card@1',
        id: 'u-moderate01',
        clonedFrom: 'elemental-fireball',
        name: 'Moderated Bolt',
        look: { school: 'Elemental', illustration: 'Fireball' },
        type: 'attack',
        types: ['attack'],
        range: 'los',
        ranges: ['los'],
        duration: 'instant',
        traits: ['Fire'],
        energyValue: null,
        copies: 2,
        text: '',
        behavior: { kind: 'builtin', of: 'fireball', params: { damage: 4 } },
      };
      const pack = { schema: 'wizwar-pack@1', interpreter: 1, name: 'Moderation pack', description: 'For the e2e', look: 'Elemental', cards: [card] };
      const r = await fetch('/api/packs', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(pack) });
      const { code } = await r.json();
      await fetch(`/api/packs/${code}/report`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ reason: 'offensive', comment: 'e2e' }) });
      return code;
    });
    if (!/^WW-/.test(code)) throw new Error(`code ${code}`);
  });
  await check('the moderation screen lists the pack and its report', async () => {
    await page.goto(`${base}/?reports=packs`);
    await page.locator('.reports-token').fill(TOKEN);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('heading', { name: 'Card packs' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /Moderation pack/ }).click();
    await page.locator('.pack-detail img[alt="Moderated Bolt"]').waitFor({ timeout: 10000 });
    await page.getByText('1 report').first().waitFor({ timeout: 5000 });
    if (shots) await page.screenshot({ path: `${shots}/pack-moderation.png` });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    if (r.violations.length) throw new Error(r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target}`).join(', '));
  });
  await check('hide, with the reason in the audit log; the code stops resolving', async () => {
    await page.getByLabel('Reason (logged)').fill('e2e hide');
    await page.getByRole('button', { name: 'Hide', exact: true }).click();
    await page.getByRole('button', { name: 'Unhide' }).waitFor({ timeout: 5000 });
    await page.locator('.pack-detail').getByText('e2e hide').waitFor({ timeout: 5000 });
    if ((await fetch(`${base}/api/packs/${code}`)).status !== 404) throw new Error('hidden pack still resolves');
    await page.getByRole('button', { name: 'Keep for good' }).click();
    await page.getByRole('button', { name: 'Stop keeping for good' }).waitFor({ timeout: 5000 });
  });
  await check('the report is in the problem reports too', async () => {
    await page.getByRole('button', { name: 'Problem reports' }).click();
    await page
      .getByText(/Card pack .* reported \(offensive\)/)
      .first()
      .waitFor({ timeout: 5000 });
  });
} catch (e) {
  errors.push(String(e));
}
if (errors.length) {
  console.error(`pack moderation: FAIL\n- ${errors.join('\n- ')}`);
  await done(1);
}
console.log('pack moderation: ok');
await done(0);

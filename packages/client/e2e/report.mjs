// Problem reports end to end (wiz-war-3e3.16): a player files a report from a match (the form, the preview with the
// display details and log lines, the screenshot, consent), the server stores it with the match's replay, and the
// admin viewer (/?reports with REPORTS_TOKEN) opens it and reproduces it: the replay opens at the reported move.
// Starts its own server with a temporary DATA_DIR (the built client must exist: npm run build).
// Usage: node packages/client/e2e/report.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('../../..', import.meta.url).pathname;
const port = 4100 + Math.floor(Math.random() * 400);
const dataDir = mkdtempSync(join(tmpdir(), 'wizwar-e2e-reports-'));
const TOKEN = 'e2e-reports-token-0123456789';
const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
  cwd: root,
  stdio: 'ignore',
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, AI_DELAY: '100', REPORTS_TOKEN: TOKEN, ANALYTICS: '0' },
});
const base = `http://localhost:${port}`;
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

try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  await page.goto(`${base}/?view=2d`);
  await page.getByLabel('Players').selectOption('2');
  await page.getByLabel('Fill empty seats with').selectOption('tactical');
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator('svg.board').waitFor({ timeout: 30000 });
  // let a few moves happen: end our phases when it is our turn, the AI plays its own
  for (let i = 0; i < 40; i++) {
    const end = page.getByRole('button', { name: /^End / }).first();
    if (await end.isVisible().catch(() => false)) await end.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(250);
  }

  // open the form from the game's Menu panel
  const link = page.locator('.game-menu .report-link');
  if (!(await link.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await link.click();
  const dialog = page.getByRole('dialog', { name: 'Report a problem' });
  await dialog.waitFor();
  await dialog.getByLabel('What happened?').fill('The wall did not block my move (e2e)');
  await dialog.getByLabel('Kind of problem').selectOption('rules');
  const send = dialog.getByRole('button', { name: 'Send report' });
  if (await send.isEnabled()) errors.push('Send is enabled before consent');
  await dialog.getByText('What will be sent').click();
  const preview = await dialog.locator('.report-preview pre').innerText();
  for (const want of ['"display.dpr"', '"display.viewport.width"', '"display.orientation"', '"display.reducedMotion"', '"logs"', '"traces"', '"session"', '"matchId"'])
    if (!preview.includes(want)) errors.push(`preview lacks ${want}`);
  if (/wizwar\.token|"token"/.test(preview)) errors.push('preview shows a token');
  await dialog.getByLabel('I agree to send this report').check();
  await send.click();
  const sent = await dialog.locator('.report-sent').innerText({ timeout: 15000 });
  const id = /r-[a-z0-9]+-[0-9a-f]{8}/.exec(sent)?.[0];
  if (!id) throw new Error(`no report id in "${sent}"`);

  const auth = { headers: { Authorization: `Bearer ${TOKEN}` } };
  const rep = await (await fetch(`${base}/api/reports/${id}`, auth)).json();
  if (!rep.replay) errors.push('the report has no replay of the match');
  if (rep.category !== 'rules') errors.push(`category ${rep.category}`);
  if (!(rep.step > 0)) errors.push(`step ${rep.step}: no moves before the report`);
  if (!rep.client['display.dpr']) errors.push('no display details stored');
  if (JSON.stringify(rep).includes('"token"')) errors.push('a token reached the store');
  const metrics = await fetch(`${base}/api/reports`).then((r) => r.status);
  if (metrics !== 404) errors.push(`the admin list answers ${metrics} without a token`);

  // the admin viewer: sign in, open the report, reproduce
  const admin = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  admin.on('pageerror', (e) => errors.push(`admin page error: ${e.message}`));
  await admin.goto(`${base}/?reports`);
  await admin.getByLabel('Admin token').fill(TOKEN);
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await admin.locator('.report-item').first().click();
  await admin.locator('.report-detail').getByText('The wall did not block my move (e2e)').waitFor();
  await admin.locator('.report-reproduce').click();
  await admin.locator('.replay-controls').waitFor({ timeout: 30000 });
  const slider = admin.getByLabel('Replay position');
  const at = Number(await slider.inputValue());
  if (at !== rep.step) errors.push(`the replay opened at move ${at}, the report was filed at move ${rep.step}`);
  if (await admin.getByText(/could not be replayed/).count()) errors.push('the reported match did not replay');
  console.log(`report ${id}: filed at move ${rep.step}, reproduced at move ${at}`);
} catch (e) {
  errors.push(String(e?.stack ?? e));
}
if (errors.length) {
  console.error(errors.join('\n'));
  await done(1);
}
console.log('report e2e: ok');
await done(0);

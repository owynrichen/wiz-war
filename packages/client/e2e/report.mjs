// Problem reports end to end (wiz-war-3e3.16): a player files a report from a match (the form, the preview with the
// display details and log lines, the screenshot, consent), the server stores it with the match's replay, and the
// admin viewer (/?reports with REPORTS_TOKEN) opens it and reproduces it: the replay opens at the reported move.
// wiz-war-l49: the screenshot holds the whole page (a DOM panel is in it, the report form is not, names are blocked
// out), and a picture the player attaches arrives without its EXIF and shows in the viewer.
// Starts its own server with a temporary DATA_DIR (the built client must exist: npm run build).
// Usage: node packages/client/e2e/report.mjs
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { launch } from './browser.mjs';

const root = new URL('../../..', import.meta.url).pathname;
const port = 4100 + Math.floor(Math.random() * 400);
const dataDir = mkdtempSync(join(tmpdir(), 'wizwar-e2e-reports-'));
const TOKEN = 'e2e-reports-token-0123456789';
// a fake GitHub issues API (wiz-war-a6k): records what the server files
const filed = [];
const fakeGithub = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    filed.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') });
    res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ number: filed.length, html_url: `https://github.com/o/r/issues/${filed.length}` }));
  });
});
await new Promise((r) => fakeGithub.listen(0, '127.0.0.1', r));
const server = spawn('npx', ['tsx', 'packages/server/src/main.ts'], {
  cwd: root,
  stdio: 'ignore',
  env: {
    ...process.env,
    PORT: String(port),
    DATA_DIR: dataDir,
    AI_DELAY: '100',
    REPORTS_TOKEN: TOKEN,
    ANALYTICS: '0',
    GITHUB_ISSUES: '1',
    GITHUB_ISSUES_TOKEN: 'e2e-fake',
    GITHUB_ISSUES_REPO: 'o/r',
    GITHUB_ISSUES_API: `http://127.0.0.1:${fakeGithub.address().port}`,
    PUBLIC_URL: 'https://wizwar.example',
  },
});
const base = `http://localhost:${port}`;
const errors = [];
let browser;
const done = async (code) => {
  server.kill();
  fakeGithub.close();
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
  // the filing flow in the chosen engine (WebKit on the webkit-phone shard, wiz-war-05j)
  browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  // a failed chunk names no file in WebKit: the requests that failed are reported with it
  const failed = [];
  page.on('requestfailed', (r) => failed.push(`${r.url().replace(base, '')} ${r.failure()?.errorText ?? ''}`));
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}${/Importing a module/.test(e.message) ? ` (failed requests: ${failed.join(', ') || 'none'})` : ''}`));
  if (process.env.REPORT_E2E_DUMP) page.on('console', (m) => m.type() === 'warning' && console.log('warn:', m.text().slice(0, 200)));
  // the page capture must not fall back to the board alone (wiz-war-05j, wiz-war-fhja)
  page.on('console', (m) => m.type() === 'warning' && /report: page capture failed/.test(m.text()) && errors.push(`page: ${m.text()}`));
  await page.goto((`${base}/?view=2d`), { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByLabel('Players').selectOption('2');
  await page.getByLabel('Fill empty seats with').selectOption('tactical');
  await page.evaluate(() => localStorage.setItem('wizwar.name', 'Zyxquor'));
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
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

  // open the form from the game's Menu panel. A decision the game is waiting on (respond, discard, a choice) is modal
  // and rightly covers the menu: answer it first (its last button passes or takes the default) (wiz-war-10t)
  const prompt = page.locator('.overlay .panel.prompt');
  for (let i = 0; i < 10 && (await prompt.isVisible().catch(() => false)); i++) {
    await prompt.locator('button').last().click({ timeout: 5000 });
    await page.waitForTimeout(300);
  }
  const link = page.locator('.game-menu .report-link');
  if (!(await link.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const opened = Date.now();
  await link.click();
  const dialog = page.getByRole('dialog', { name: 'Report a problem' });
  await dialog.waitFor();
  await dialog.getByLabel('What happened?').fill('The wall did not block my move (e2e)');
  // the page screenshot: wait for it, then look at what it holds
  const shotImg = dialog.getByRole('img', { name: 'Screenshot of the game' });
  await shotImg.waitFor({ timeout: 45000 });
  // how close the capture comes to its 30 s limit on this runner (wiz-war-2pzk)
  console.log(`page capture shown ${Date.now() - opened} ms after opening the form`);
  const probe = await page.evaluate(() => {
    const img = document.querySelector('.report-shot img');
    const r = (el) => el && (({ x, y, width, height }) => ({ x, y, w: width, h: height }))(el.getBoundingClientRect());
    return {
      w: img.naturalWidth,
      h: img.naturalHeight,
      vw: innerWidth,
      vh: innerHeight,
      src: img.src.slice(0, 30),
      panel: r(document.querySelector('.panel.turn')),
      dlg: r(document.querySelector('dialog[open]')),
    };
  });
  if (!probe.src.startsWith('data:image/jpeg')) errors.push(`screenshot is ${probe.src}`);
  if (Math.abs(probe.w / probe.h - probe.vw / probe.vh) > 0.02) errors.push(`screenshot ${probe.w}x${probe.h} is not the ${probe.vw}x${probe.vh} page`);
  if (!probe.panel || !probe.dlg) errors.push('no turn panel or dialog on the page');
  // Playwright's own screenshot of the page without the form, and one with it, compared region by region
  const hidden = (v) => page.evaluate((v) => document.querySelector('[data-report-hide]').style.setProperty('display', v), v);
  await hidden('none');
  await page.waitForTimeout(300);
  const truth = (await page.screenshot({ type: 'png' })).toString('base64');
  await hidden('block');
  await page.waitForTimeout(300);
  const withForm = (await page.screenshot({ type: 'png' })).toString('base64');
  const diff = await page.evaluate(
    async ({ truth, withForm, panel, dlg }) => {
      const load = (src) => new Promise((r) => Object.assign(new Image(), { onload: (e) => r(e.target), src }));
      const K = 32,
        W = Math.round(innerWidth / K),
        H = Math.round(innerHeight / K);
      const px = (img) => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, W, H);
        return g.getImageData(0, 0, W, H).data;
      };
      const shot = px(document.querySelector('.report-shot img'));
      const page = px(await load(`data:image/png;base64,${truth}`));
      const form = px(await load(`data:image/png;base64,${withForm}`));
      const mean = (a, b, r) => {
        let d = 0,
          n = 0;
        for (let y = Math.floor(r.y / K); y < Math.min(H, (r.y + r.h) / K); y++)
          for (let x = Math.floor(r.x / K); x < Math.min(W, (r.x + r.w) / K); x++) {
            const i = (y * W + x) * 4;
            d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
            n++;
          }
        return d / Math.max(1, n) / 3;
      };
      const all = { x: 0, y: 0, w: innerWidth, h: innerHeight };
      return { all: mean(shot, page, all), panel: mean(shot, page, panel), dlgPage: mean(shot, page, dlg), dlgForm: mean(shot, form, dlg) };
    },
    { truth, withForm, panel: probe.panel, dlg: probe.dlg },
  );
  if (process.env.REPORT_E2E_DUMP) {
    writeFileSync(join(process.env.REPORT_E2E_DUMP, 'truth.png'), Buffer.from(truth, 'base64'));
    const src = await shotImg.getAttribute('src');
    writeFileSync(join(process.env.REPORT_E2E_DUMP, 'shot.jpg'), Buffer.from(src.split(',')[1], 'base64'));
  }
  const f = (n) => n.toFixed(1);
  console.log(`screenshot ${probe.w}x${probe.h}: differs from the page by ${f(diff.all)}, turn panel ${f(diff.panel)}, form area ${f(diff.dlgPage)} (vs with the form ${f(diff.dlgForm)})`);
  // the whole page, the turn panel (DOM) included, is in the capture
  if (diff.all > 30) errors.push(`the screenshot does not look like the page (${f(diff.all)})`);
  if (diff.panel > 30) errors.push(`the turn panel is not in the screenshot (${f(diff.panel)})`);
  // the form is not: where it is, the capture looks like the page under it, not like the form
  if (!(diff.dlgPage < diff.dlgForm)) errors.push(`the report form is in the screenshot (${f(diff.dlgPage)} vs ${f(diff.dlgForm)})`);

  // attach a picture carrying EXIF/GPS: it is shown, made smaller, and sent without the metadata
  const exif = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 });
    const g = c.getContext('2d');
    g.fillStyle = '#c33';
    g.fillRect(0, 0, 3000, 2000);
    const b = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
    const app1 = [...'Exif\0\0GPSLatitude 51.5074 SECRET'].map((ch) => ch.charCodeAt(0));
    const seg = [0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255, ...app1];
    return [...b.slice(0, 2), ...seg, ...b.slice(2)];
  });
  const photo = join(dataDir, 'photo.jpg');
  writeFileSync(photo, Buffer.from(exif));
  await dialog.getByLabel('Attach a screenshot').setInputFiles(photo);
  await dialog.getByRole('img', { name: 'Attached picture 1' }).waitFor({ timeout: 10000 });
  const att = await dialog.getByRole('img', { name: 'Attached picture 1' }).evaluate((i) => ({ w: i.naturalWidth, h: i.naturalHeight, src: i.src }));
  if (Math.max(att.w, att.h) > 1600) errors.push(`attachment not downscaled: ${att.w}x${att.h}`);
  if (Buffer.from(att.src.split(',')[1], 'base64').includes('SECRET')) errors.push('attachment kept its EXIF');
  // remove and re-add, to exercise remove
  await dialog.getByRole('button', { name: 'Remove picture 1' }).dispatchEvent('click');
  if (await dialog.getByRole('img', { name: 'Attached picture 1' }).count()) errors.push('remove did not remove the picture');
  await dialog.getByLabel('Attach a screenshot').setInputFiles(photo);
  await dialog.getByRole('img', { name: 'Attached picture 1' }).waitFor({ timeout: 10000 });
  await dialog.getByLabel('Kind of problem', { exact: true }).selectOption('rules');
  const send = dialog.getByRole('button', { name: 'Send report' });
  if (await send.isEnabled()) errors.push('Send is enabled before consent');
  await dialog.getByText('What will be sent').click();
  const preview = await dialog.locator('.report-preview pre').innerText();
  for (const want of ['"display.dpr"', '"display.viewport.width"', '"display.orientation"', '"display.reducedMotion"', '"logs"', '"traces"', '"session"', '"matchId"'])
    if (!preview.includes(want)) errors.push(`preview lacks ${want}`);
  if (/wizwar\.token|"token"/.test(preview)) errors.push('preview shows a token');
  // the public issue: summary by default; the player opts in to full details
  const summaryOpt = dialog.getByRole('radio', { name: /Summary and a private link/ });
  const fullOpt = dialog.getByRole('radio', { name: /Publish full details/ });
  if (!(await summaryOpt.isChecked())) errors.push('the public issue does not default to the summary');
  await fullOpt.check();
  if (!(await dialog.locator('.report-preview pre').innerText()).includes('"publish": "full"')) errors.push('preview does not show the publish choice');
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
  if (!rep.hasScreenshot) errors.push('no screenshot stored');
  if (rep.publish !== 'full') errors.push(`publish ${rep.publish}`);
  for (let i = 0; i < 40 && !filed.length; i++) await new Promise((r) => setTimeout(r, 250));
  const issue = filed[0];
  if (!issue) errors.push('no GitHub issue filed');
  else {
    if (issue.url !== '/repos/o/r/issues' || issue.auth !== 'Bearer e2e-fake') errors.push(`issue posted to ${issue.url}`);
    if (!issue.body.labels?.includes('category:rules')) errors.push(`labels ${issue.body.labels}`);
    const text = JSON.stringify(issue.body);
    if (text.includes('Zyxquor') || text.includes(id)) errors.push('the issue holds a name or the report id');
    const img = /!\[screenshot\]\(https:\/\/wizwar\.example(\/api\/report-files\/[^)]+)\)/.exec(issue.body.body)?.[1];
    if (!img) errors.push('the full-details issue has no screenshot link');
    else if ((await fetch(base + img)).headers.get('content-type') !== 'image/jpeg') errors.push('the published screenshot is not served');
  }
  if (rep.attachments?.length !== 1) errors.push(`attachments ${JSON.stringify(rep.attachments)}`);
  const stored = Buffer.from(await (await fetch(`${base}/api/reports/${id}/attachment/0`, auth)).arrayBuffer());
  if (stored[0] !== 0xff || stored[1] !== 0xd8 || stored.includes('SECRET') || stored.includes('Exif')) errors.push('the stored attachment is not a clean JPEG');
  if (JSON.stringify(rep).includes('"token"')) errors.push('a token reached the store');
  const metrics = await fetch(`${base}/api/reports`).then((r) => r.status);
  if (metrics !== 404) errors.push(`the admin list answers ${metrics} without a token`);

  // the admin viewer: sign in, open the report, reproduce
  const admin = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  admin.on('pageerror', (e) => errors.push(`admin page error: ${e.message}`));
  await admin.goto((`${base}/?reports`), { waitUntil: 'domcontentloaded', timeout: 60000 });
  await admin.getByLabel('Admin token').fill(TOKEN);
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await admin.locator('.report-item').first().click();
  await admin.locator('.report-detail').getByText('The wall did not block my move (e2e)').waitFor();
  await admin.getByRole('img', { name: 'Screenshot of the game' }).waitFor();
  await admin.getByRole('img', { name: 'Attached picture 1' }).waitFor();
  if (filed.length) await admin.locator('.report-issue a').waitFor();
  await admin.locator('.report-reproduce').click();
  await admin.locator('.replay-controls').waitFor({ timeout: 30000 });
  const slider = admin.getByLabel('Replay position');
  const at = Number(await slider.inputValue());
  if (at !== rep.step) errors.push(`the replay opened at move ${at}, the report was filed at move ${rep.step}`);
  if (await admin.getByText(/could not be replayed/).count()) errors.push('the reported match did not replay');
  console.log(`report ${id}: filed at move ${rep.step}, reproduced at move ${at}`);

  // wiz-war-f7v: on an iPhone the last words can sit in an uncommitted composition (predictive text) that no input
  // event has reported when Send is pressed; the whole text is still sent
  // WebKit where it is installed (locally, CI's webkit-phone shard); the Chromium shards' runners have only Chromium's
  // shell, where the same simulated composition runs
  const wk = await webkit.launch().catch(() => chromium.launch());
  console.log(`composition check in ${wk.browserType().name()}`);
  try {
    const ios = await wk.newPage({ viewport: { width: 440, height: 796 }, hasTouch: true, isMobile: false });
    // a chunk still loading when the page is left fails its import in WebKit: not an error of the page's
    let leaving = false;
    ios.on('pageerror', (e) => !(leaving && /Importing a module script failed/.test(e.message)) && errors.push(`webkit page error: ${e.message}`));
    // from the menu: Settings > Privacy > Report a problem
    const openForm = async () => {
      leaving = true;
      await ios.goto((`${base}/`), { waitUntil: 'domcontentloaded', timeout: 60000 }).finally(() => (leaving = false));
      await ios.locator('.menu-buttons .settings-link').click();
      await ios.getByRole('tab', { name: 'Privacy' }).click();
      await ios.locator('.report-link').click();
    };
    let sentBody = null;
    await ios.route('**/api/reports', async (route) => {
      sentBody = JSON.parse(route.request().postData() ?? '{}');
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, id: 'r-e2e' }) });
    });
    await openForm();
    const dlg = ios.getByRole('dialog', { name: 'Report a problem' });
    await dlg.waitFor();
    const what = dlg.getByLabel('What happened?');
    // wiz-war-ybj (#47): on a phone the description is big and readable (>= 30% of the dialog body, 6+ lines, 16px
    // so iOS doesn't zoom), grows with its text, and stays in view with the keyboard up (a shorter visualViewport)
    const size = () =>
      what.evaluate((el) => {
        const body = el.closest('.ui-dialog-body').getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { h: r.height, top: r.top, bottom: r.bottom, body: body.height, font: parseFloat(cs.fontSize), line: parseFloat(cs.lineHeight), vh: innerHeight };
      });
    let s0 = await size();
    if (s0.h < 0.3 * s0.body || s0.h < 6 * s0.line || s0.font < 16) errors.push(`phone: the description is too small ${JSON.stringify(s0)}`);
    await what.fill(Array.from({ length: 14 }, (_, i) => `line ${i}`).join('\n'));
    const s1 = await size();
    if (s1.h <= s0.h) errors.push(`phone: the description doesn't grow with its text ${JSON.stringify([s0, s1])}`);
    await ios.setViewportSize({ width: 440, height: 450 });
    await what.focus();
    await ios.waitForTimeout(200);
    s0 = await size();
    if (s0.top < 0 || s0.top > s0.vh - 3 * s0.line || s0.h < 4 * s0.line) errors.push(`phone keyboard: the description is out of view ${JSON.stringify(s0)}`);
    await ios.setViewportSize({ width: 440, height: 796 });
    await what.fill('Tap to tuck everything away\n Th');
    await dlg.getByLabel('I agree to send this report').check();
    const full = 'Tap to tuck everything away\n The board and the hand fill the space';
    await what.evaluate((el, full) => {
      el.focus();
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      // the composing text lands in the field without an input event React sees
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, full);
      el.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: 'space' }));
    }, full);
    await dlg.getByRole('button', { name: 'Send report' }).click();
    for (let i = 0; i < 40 && !sentBody; i++) await ios.waitForTimeout(100);
    if (sentBody?.description !== full) errors.push(`composition: the report sent ${JSON.stringify(sentBody?.description)}, not the whole text`);
    // a composition that ends updates the text too
    await openForm();
    await dlg.waitFor();
    await what.fill('Hel');
    await what.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Hello');
      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Hello' }));
    });
    // a lost tap on the box (wiz-war-qvys, about 1 run in 15 in Linux WebKit) reports the events the page saw
    await ios.evaluate(() => {
      window.__ev = [];
      for (const ty of ['pointerdown', 'pointerup', 'click', 'change', 'touchstart', 'touchend'])
        addEventListener(
          ty,
          (e) =>
            window.__ev.push(
              `${ty} ${e.target?.tagName}.${e.target?.className} checked=${document.querySelector('.report-consent input, input[type=checkbox]:last-of-type')?.checked} t=${Math.round(performance.now())}`,
            ),
          true,
        );
      window.__mounts = document.querySelectorAll('[role=dialog]').length;
    });
    await dlg
      .getByLabel('I agree to send this report')
      .check()
      .catch(async (e) => {
        throw new Error(
          `${e.message.split('\n')[0]} DIAG ${JSON.stringify(await ios.evaluate(() => [window.__ev, window.__mounts, document.querySelectorAll('[role=dialog]').length, document.activeElement?.outerHTML.slice(0, 80)]))}`,
        );
      });
    if ((await what.inputValue()) !== 'Hello') errors.push(`composition: after compositionend the field reads ${await what.inputValue()}`);
  } finally {
    await wk.close();
  }
} catch (e) {
  errors.push(String(e?.stack ?? e));
}
if (errors.length) {
  console.error(errors.join('\n'));
  await done(1);
}
console.log('report e2e: ok');
await done(0);

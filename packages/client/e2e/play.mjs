// End-to-end smoke test: create a match vs AI in a real browser and play it to the end.
// Usage: BASE=http://localhost:3000 node e2e/play.mjs
// TURNS=n stops after n of your own turns instead of finishing the game (CI's 3D run: finishing a game and
// the replay are covered by the 2D run, and rendering a whole game in software WebGL is slow).
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const out = process.env.OUT;
const limitMs = Number(process.env.LIMIT_MS ?? 8 * 60_000);
const view = process.env.VIEW === '3d' ? '3d' : '2d';
const maxTurns = Number(process.env.TURNS ?? 0);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
// VIEWPORT=WxH: CI's 3D run uses a smaller window, since software WebGL cost grows with pixel count
const [vw, vh] = (process.env.VIEWPORT ?? '1440x900').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: vw, height: vh } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${base}/?view=${view}`);
await page.getByLabel('Players').selectOption('3');
await page.getByLabel('Fill empty seats with').selectOption('competitive');
await page.getByRole('button', { name: 'Create match' }).click();
await page.getByRole('button', { name: 'Start match' }).click();
await page.locator(view === '3d' ? '.board3d canvas' : 'svg.board').waitFor({ timeout: 30000 });
if (view === '3d') {
  // the 3D board must actually render: a drawn board compresses far larger than a blank canvas
  await page.waitForTimeout(3000);
  const png = await page.locator('.board3d canvas').screenshot({ timeout: 90000, animations: 'allow' });
  if (png.length < 100_000) errors.push(`3D board looks blank (${png.length} bytes)`);
}

const start = Date.now();
let casts = 0;
let moves = 0;
let turns = 0;
let rng = 12345;
const rand = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

async function visible(locator) {
  return (await locator.count()) > 0 && (await locator.first().isVisible());
}

while (Date.now() - start < limitMs) {
  if (await visible(page.locator('.endgame'))) break;
  if (maxTurns && turns >= maxTurns) break;
  const prompt = page.locator('.prompt');
  if (await visible(prompt)) {
    // the prompt can close between the check and the read
    const title =
      (await prompt
        .locator('h3')
        .textContent({ timeout: 2000 })
        .catch(() => '')) ?? '';
    if (title.startsWith('Respond')) {
      // prompts can close on their own (timers, other players), so in-game clicks never fail the run
      const counters = prompt.locator('.options .menu-item');
      const confirmCounter = prompt.locator('.respond-confirm');
      if (await visible(confirmCounter)) await confirmCounter.click({ timeout: 5000 }).catch(() => {});
      else if ((await counters.count()) && rand() < 0.7)
        await counters
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
      else
        await prompt
          .getByRole('button', { name: /^Pass/ })
          .click({ timeout: 5000 })
          .catch(() => {});
    } else if (title.startsWith('Discard')) {
      const need = Number(title.match(/\d+/)[0]);
      for (let i = 0; i < need; i++)
        await prompt
          .locator('.card')
          .nth(i)
          .click({ timeout: 5000 })
          .catch(() => {});
      await prompt
        .getByRole('button', { name: /^Discard/ })
        .click({ timeout: 5000 })
        .catch(() => {});
    } else {
      const opts = prompt.locator('.options > *');
      await opts
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
      const confirm = prompt.getByRole('button', { name: /^Confirm/ });
      if (await visible(confirm)) await confirm.click({ timeout: 5000 }).catch(() => {});
    }
    await page.waitForTimeout(150);
    continue;
  }
  const endBtn = page.getByRole('button', { name: 'End Move & Cast' });
  if (await visible(endBtn)) {
    // try casting a usable card at a highlighted target
    const usable = page.locator('.hand .card.usable');
    if ((await usable.count()) && rand() < 0.6) {
      // the hand can change under us (an opponent's spell, the turn ending): skip and look again
      if (
        !(await usable
          .nth(Math.floor(rand() * (await usable.count())))
          .click({ timeout: 5000 })
          .then(
            () => true,
            () => false,
          ))
      )
        continue;
      await page.waitForTimeout(100);
      // the selected card's actions (wiz-war-830.7.5.6.1.1): "Choose a target" folds it into the turn panel's chip
      const chooseTarget = page.locator('.card-inspect .card-target');
      const targeted = await visible(chooseTarget);
      if (targeted) await chooseTarget.click({ timeout: 5000 }).catch(() => {});
      const targets = !targeted ? page.locator('.no-targets') : view === '3d' ? page.locator('.side .options details .menu-item') : page.locator('svg .sq.hl, svg .edge-hl, svg .wiz.hl, svg .obj.hl');
      const opts = page.locator('.card-inspect .card-action');
      // open the targeted list (a summary click would close it again if it is already open)
      if (view === '3d')
        await page
          .locator('.side .options details')
          .evaluateAll((ds) => ds.forEach((d) => (d.open = true)))
          .catch(() => {});
      if (await targets.count()) {
        // the selection can end under us (the turn ending, an opponent's spell): skip and look again
        if (
          !(await targets
            .nth(Math.floor(rand() * (await targets.count())))
            .click({ force: true, timeout: 5000 })
            .then(
              () => true,
              () => false,
            ))
        )
          continue;
        const menu = page.locator('.menu .menu-item');
        if (await visible(menu))
          await menu
            .first()
            .click({ timeout: 5000 })
            .catch(() => {});
        casts++;
      } else if (await opts.count()) {
        await opts
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
        casts++;
      } else await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      continue;
    }
    const mv = page.locator('svg .sq.mv');
    if (view === '3d' && rand() < 0.7) {
      // keyboard movement (shared with 2D); illegal directions are simply ignored
      await page.keyboard.press(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][Math.floor(rand() * 4)]);
      moves++;
      await page.waitForTimeout(150);
      continue;
    }
    if (view === '2d' && (await mv.count()) && rand() < 0.7) {
      await mv.nth(Math.floor(rand() * (await mv.count()))).click({ force: true });
      moves++;
      await page.waitForTimeout(120);
      continue;
    }
    await endBtn.click({ timeout: 5000 }).catch(() => {});
    turns++;
    await page.waitForTimeout(150);
    continue;
  }
  const draw = page.locator('.discard-draw button.primary');
  if (await visible(draw)) {
    await draw
      .first()
      .click({ timeout: 5000 })
      .catch(() => {}); // the panel may close as the turn moves on
    await page.waitForTimeout(150);
    continue;
  }
  await page.waitForTimeout(200);
}

const done = await visible(page.locator('.endgame'));
const heading = done ? await page.locator('.endgame h2').textContent() : null;
if (out) await page.screenshot({ path: `${out}/e2e-end.png` });

// Replay: the download serves a valid file, and the viewer can step through the game
let replay = null;
if (done) {
  const href = await page.locator('.endgame a', { hasText: 'Download replay' }).getAttribute('href');
  const rec = await (await page.request.get(new URL(href, base).toString())).json();
  await page.getByRole('button', { name: 'Watch replay' }).click();
  await page.locator('.replay-controls').waitFor();
  const total = rec.actions.length;
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const played = await page
    .locator('.side .panel .small')
    .filter({ hasText: /^Step / })
    .textContent();
  await page.locator('input[type=range]').fill(String(Math.floor(total / 2)));
  const mid = await page
    .locator('.side .panel .small')
    .filter({ hasText: /^Step / })
    .textContent();
  await page.getByRole('button', { name: 'Last step', exact: true }).click();
  const end = await page
    .locator('.side .panel .small')
    .filter({ hasText: /^Step / })
    .textContent();
  if (out) await page.screenshot({ path: `${out}/e2e-replay.png` });
  const boards = view === '3d' ? 4 : await page.locator('svg.board image').count();
  replay = { total, played, mid, end, boards, format: rec.format };
  if (!end.startsWith(`Step ${total}/${total}`) || boards < 2) errors.push(`replay check failed: ${JSON.stringify(replay)}`);
}
// one click on Back to lobby is enough (wiz-war-3e3.7)
let lobbyOneClick = null;
if (done) {
  await page
    .getByRole('button', { name: 'Close', exact: true })
    .first()
    .click({ timeout: 5000 })
    .catch(() => {});
  const back = page.getByRole('button', { name: 'Back to lobby' });
  if (await back.isVisible().catch(() => false)) {
    await back.click();
    lobbyOneClick = await page
      .getByRole('button', { name: 'Create match' })
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      );
    if (!lobbyOneClick) errors.push('Back to lobby needed more than one click');
  }
}
console.log(JSON.stringify({ finished: done, lobbyOneClick, heading, replay, casts, moves, turns, seconds: Math.round((Date.now() - start) / 1000), errors }));
await browser.close();
const enough = maxTurns ? done || (turns >= maxTurns && moves + casts > 0) : done;
if (!enough || errors.length) process.exit(1);

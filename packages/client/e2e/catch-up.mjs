// Multiplayer catch-up (wiz-war-19o): a player whose table loads slowly (throttled 3D models) while another human
// and the computer players move gets a catch-up replay of the moves they missed once the veil drops: a skippable
// progress banner, then a summary, with the unseen chronicle entries marked.
// Needs a server started with E2E_SCENARIO where s1 moves first and no one can win (tools/e2e-all.mjs does this).
// Usage: BASE=http://localhost:3200 [DELAY_MS=10000] node e2e/catch-up.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const gl = process.env.E2E_GL ?? (process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=swiftshader');
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
const DELAY = Number(process.env.DELAY_MS ?? 10000);
const browser = await chromium.launch({ args: [gl, '--enable-webgl', '--ignore-gpu-blocklist'] });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(30000 * SLOW);
await page.route(/\.glb(\?|$)/, async (route) => {
  await new Promise((r) => setTimeout(r, DELAY));
  await route.continue().catch(() => {});
});
let catchup = null;
page.on('websocket', (ws) =>
  ws.on('framereceived', (f) => {
    const m = JSON.parse(String(f.payload));
    if (m.t === 'catchup') catchup = { missed: m.missed, views: m.views.length };
  }),
);

await page.goto(`${base}/?view=3d&debug3d&quality=low`);
await page.getByRole('button', { name: 'Create match' }).click({ timeout: 20000 });

// a second human, playing over the socket: it joins the browser's match and plays whenever it may
const bot = new WebSocket(base.replace(/^http/, 'ws') + '/ws');
let joined = false;
let ready = false;
let moves = 0;
let turn = -1;
const send = (m) => bot.send(JSON.stringify(m));
bot.onopen = () => send({ t: 'auth', name: 'Other player' });
bot.onmessage = (ev) => {
  const m = JSON.parse(String(ev.data));
  if (m.t === 'lobby' && !joined) {
    const open = m.matches.find((x) => x.status === 'lobby' && x.seats.some((s) => s.kind === 'open'));
    if (open) {
      joined = true;
      send({ t: 'join', matchId: open.id });
    }
  }
  if (m.t === 'state') {
    if (m.loading && !ready) send({ t: 'ready', matchId: m.matchId });
    ready = true;
    const acts = m.actions ?? [];
    if (!acts.length) return;
    if (m.view.turn.number !== turn) {
      turn = m.view.turn.number;
      moves = 0;
    }
    const move = moves < 2 ? acts.find((a) => a.kind === 'move') : null;
    if (move) moves++;
    const pick =
      move ?? acts.find((a) => a.action.type === 'endMoveCast') ?? acts.find((a) => a.action.type === 'draw') ?? acts.find((a) => a.action.type === 'respond' && a.action.cardId === null) ?? acts[0];
    setTimeout(() => send({ t: 'action', matchId: m.matchId, action: pick.action }), 150);
  }
};
for (let i = 0; i < 40 && !joined; i++) await page.waitForTimeout(250);
await page.getByRole('button', { name: 'Start match' }).click({ timeout: 20000 });
await page.locator('.board3d-veil').waitFor({ timeout: 60000 * SLOW });
await page.locator('.board3d-veil').waitFor({ state: 'detached', timeout: 180000 * SLOW });
const banner = page.locator('.catch-up');
await banner.waitFor({ timeout: 15000 * SLOW });
const progress = (await banner.textContent()) ?? '';
await page.getByRole('button', { name: 'Skip' }).click();
await page.getByText(/You missed \d+ moves?/).waitFor({ timeout: 10000 * SLOW });
const unseen = await page.locator('.log-unseen').count();
bot.close();
await browser.close();

const fails = [...errors];
if (!joined) fails.push('the second player could not join');
if (!catchup || catchup.missed < 1) fails.push(`no catch-up of missed moves arrived (${JSON.stringify(catchup)})`);
if (!/Catching up/.test(progress)) fails.push(`the catch-up banner read "${progress}"`);
if (unseen < 1) fails.push('no chronicle entries were marked as unseen');
console.log(JSON.stringify({ catchup, progress, unseen }));
if (fails.length) {
  console.error(fails.join('\n'));
  process.exit(1);
}
console.log('multiplayer catch-up: ok');

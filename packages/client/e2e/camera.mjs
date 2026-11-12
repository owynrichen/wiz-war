// 3D follow camera smoothness: samples the camera every animation frame while wizards move and turns
// pass, and fails on sudden jumps (a frame that moves far more than the motion around it).
// Usage: BASE=http://localhost:3000 node e2e/camera.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const [vw, vh] = (process.env.VIEWPORT ?? '1300x850').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: vw, height: vh } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}/?view=3d&debug3d`);
await page.getByRole('button', { name: 'Create match' }).click();
await page.getByRole('button', { name: 'Start match' }).click();
await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
// an AI counter-spell prompt may cover the board: answer it first
for (let i = 0; i < 40; i++) {
  const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
  if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
  if (await page.getByRole('button', { name: 'Follow', exact: true }).click({ timeout: 2000 }).then(() => true, () => false)) break;
}
await page.waitForTimeout(3000);
// record camera position and target every frame
await page.evaluate(() => {
  const w = window;
  w.__samples = [];
  const tick = () => {
    const { camera, controls } = w.__wizwar3d;
    w.__samples.push([performance.now(), camera.position.x, camera.position.y, camera.position.z, controls.target.x, controls.target.z]);
    w.__raf = requestAnimationFrame(tick);
  };
  tick();
});
const SECONDS = Number(process.env.SECONDS ?? 40);
const end = Date.now() + SECONDS * 1000;
while (Date.now() < end) {
  const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
  if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
  else if (await page.getByRole('button', { name: 'End Move & Cast' }).isVisible().catch(() => false)) {
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][Math.floor(Math.random() * 4)]);
      await page.waitForTimeout(400);
    }
    await page.getByRole('button', { name: 'End Move & Cast' }).click({ timeout: 3000 }).catch(() => {});
  } else {
    const draw = page.locator('.discard-draw button.primary');
    if (await draw.isVisible().catch(() => false)) await draw.first().click({ timeout: 3000 }).catch(() => {});
  }
  await page.waitForTimeout(250);
}
const samples = await page.evaluate(() => (cancelAnimationFrame(window.__raf), window.__samples));
// per-frame speed (units/s) of camera and target; a jump is a single frame far faster than any glide
// Per-frame step of camera + target. A jump is a step that is both large in absolute terms and far larger
// than the steps either side of it (a snap), or faster than the camera's speed cap allows (a whip).
// Frame rate in CI (software GL) is low, so limits are per frame at 1/20 s frames.
const steps = [];
for (let i = 1; i < samples.length; i++) {
  const a = samples[i - 1];
  const b = samples[i];
  steps.push({ at: Math.round(b[0] - samples[0][0]), d: Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) + Math.hypot(b[4] - a[4], b[5] - a[5]) });
}
const CAP = 7 * 3 * 2 * (1 / 20) + 0.05; // preset glide speed cap for camera + target, per frame
const jumps = [];
for (let i = 0; i < steps.length; i++) {
  const { d, at } = steps[i];
  const around = Math.max(steps[i - 1]?.d ?? 0, steps[i + 1]?.d ?? 0);
  if (d > CAP || (d > 0.3 && d > 4 * around)) jumps.push({ at, dist: +d.toFixed(2) });
}
// draw-call budget (wiz-war-8ew.9): instancing keeps the board well under this
const DRAW_CALL_BUDGET = 350;
const callsPerFrame = await page.evaluate(
  () =>
    new Promise((ok) => {
      const { gl } = window.__wizwar3d;
      gl.info.autoReset = false;
      gl.info.reset();
      const f0 = gl.info.render.frame;
      setTimeout(() => ok(Math.round(gl.info.render.calls / Math.max(1, gl.info.render.frame - f0))), 1500);
    }),
);
if (callsPerFrame > DRAW_CALL_BUDGET) errors.push(`draw calls per frame ${callsPerFrame} > budget ${DRAW_CALL_BUDGET}`);
const result = { frames: samples.length, callsPerFrame, maxStepUnits: Math.max(0, ...jumps.map((j) => j.dist)), jumps: jumps.slice(0, 10), errors };
console.log(JSON.stringify(result));
await browser.close();
if (jumps.length || errors.length) process.exit(1);

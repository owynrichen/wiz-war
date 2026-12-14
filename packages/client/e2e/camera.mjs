// 3D follow camera smoothness: samples the camera every animation frame while wizards move and turns
// pass, and fails on sudden jumps (a frame that moves far more than the motion around it).
// Also: Top/Angled frame every play area at phone/tablet/desktop sizes, pan bounds, per-player views, replay
// (wiz-war-8ew.44). SHOTS=<folder> saves screenshots.
// Usage: BASE=http://localhost:3000 node e2e/camera.mjs
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { cameraButton } from './cameraPanel.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const [vw, vh] = (process.env.VIEWPORT ?? '1300x850').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: vw, height: vh } });
const errors = [];
// CI runners render WebGL in software on 2 CPUs: waits scale by this factor there
const SLOW = Number(process.env.E2E_SLOW ?? (process.env.CI ? 3 : 1));
// screenshots, clicks and evaluations too: a loaded machine's page can be busy past 30 s behind its frames (wiz-war-tx7)
page.setDefaultTimeout(30000 * SLOW);
/** Polls `check` (async, returns a value) until `ok(value)` or the time runs out; returns the last value. */
async function until(check, ok, ms) {
  const end = Date.now() + ms * SLOW;
  let v = await check();
  while (!ok(v) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 250));
    v = await check();
  }
  return v;
}
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}/?view=3d&debug3d`);
await page.getByRole('button', { name: 'Create match' }).click();
await page.getByRole('button', { name: 'Start match' }).click();
await page.locator('.board3d canvas').waitFor({ timeout: 30000 });
// the board draws once its shaders and textures are ready (the start-up veil, wiz-war-av3)
await page.locator('.board3d-setup').waitFor({ state: 'detached', timeout: 90000 });
// an AI counter-spell prompt may cover the board: answer it first
for (let i = 0; i < 40; i++) {
  const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
  if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
  if (
    await cameraButton(page, 'Follow')
      .evaluate((el) => el.click(), null, { timeout: 2000 })
      .then(
        () => true,
        () => false,
      )
  )
    break;
}
await page.waitForTimeout(3000);
// the AI keeps attacking: its automatic replays would take the camera mid-check, so only the test's own replays run
const autoBox = page.locator('.camera-auto input');
if (await autoBox.isChecked().catch(() => false)) await autoBox.uncheck();
// PART: follow (smoothness, draw calls, pan, per-player views), framing (Top and Angled at four sizes), replay (replays,
// Skip, first person); comma-separated. CI runs them on separate runners to keep each well under 10 minutes; unset runs all
const PART = process.env.PART ?? 'follow,framing,replay';
const part = (p) => PART.split(',').includes(p);
const timings = {};
let lap = Date.now();
const mark = (name) => {
  timings[name] = Math.round((Date.now() - lap) / 1000);
  lap = Date.now();
};
let samples = [];
const jumps = [];
let callsPerFrame = 0;
if (part('follow')) {
  // record camera position and target every frame
  await page.evaluate(() => {
    const w = window;
    w.__samples = [];
    const tick = () => {
      const { camera, controls } = w.__wizwar3d;
      w.__samples.push([performance.now(), camera.position.x, camera.position.y, camera.position.z, controls.target.x, controls.target.z]);
      w.__raf = requestAnimationFrame(tick);
    };
    // from a frame, not now: a sample taken mid-frame and the next taken a few ms later would see a whole frame's
    // glide (after any stall before sampling began) as one 5 ms step
    w.__raf = requestAnimationFrame(tick);
  });
  const SECONDS = Number(process.env.SECONDS ?? 40);
  const end = Date.now() + SECONDS * 1000;
  while (Date.now() < end) {
    const pass = page.locator('.prompt').getByRole('button', { name: /^Pass/ });
    if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 3000 }).catch(() => {});
    else if (
      await page
        .getByRole('button', { name: 'End Move & Cast' })
        .isVisible()
        .catch(() => false)
    ) {
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][Math.floor(Math.random() * 4)]);
        await page.waitForTimeout(400);
      }
      await page
        .getByRole('button', { name: 'End Move & Cast' })
        .click({ timeout: 3000 })
        .catch(() => {});
    } else {
      const draw = page.locator('.discard-draw button.primary');
      if (await draw.isVisible().catch(() => false))
        await draw
          .first()
          .click({ timeout: 3000 })
          .catch(() => {});
    }
    await page.waitForTimeout(250);
  }
  samples = await page.evaluate(() => (cancelAnimationFrame(window.__raf), window.__samples));
  // per-frame speed (units/s) of camera and target; a jump is a single frame far faster than any glide
  // Per-frame step of camera + target. A jump is a step that is both large in absolute terms and far larger
  // than the steps either side of it (a snap), or faster than the camera's speed cap allows (a whip).
  // Frame rate in CI (software GL) is low, so limits are per frame at 1/20 s frames.
  const steps = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    // scaled to a 1/20 s frame: a hitch (one long frame on a busy runner) moves a gliding camera further in that one
    // frame, which is not a snap
    const d = Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) + Math.hypot(b[4] - a[4], b[5] - a[5]);
    steps.push({ at: Math.round(b[0] - samples[0][0]), d: d * Math.min(1, 50 / Math.max(1, b[0] - a[0])) });
  }
  const CAP = 7 * 3 * 2 * (1 / 20) + 0.05; // preset glide speed cap for camera + target, per frame
  for (let i = 0; i < steps.length; i++) {
    const { d, at } = steps[i];
    const around = Math.max(steps[i - 1]?.d ?? 0, steps[i + 1]?.d ?? 0);
    if (d > CAP || (d > 0.3 && d > 4 * around)) jumps.push({ at, dist: +d.toFixed(2) });
  }
  // draw-call budget (wiz-war-8ew.9): instancing keeps the board well under this. The median frame over 1.5 s, not
  // the mean: a spell effect or a piece's move adds calls for a few frames, and a mean over a short window that
  // catches one would measure the AI's timing rather than the board (wiz-war-x7i)
  const DRAW_CALL_BUDGET = 350;
  const drawCalls = await page.evaluate(
    () =>
      new Promise((ok) => {
        const { gl } = window.__wizwar3d;
        gl.info.autoReset = false;
        gl.info.reset();
        const per = [];
        let calls = gl.info.render.calls;
        let frame = gl.info.render.frame;
        const end = performance.now() + 1500;
        const tick = () => {
          // calls per displayed frame (gl.info's frame counter also counts the off-screen renders, which draw little)
          const dc = gl.info.render.calls - calls;
          if (gl.info.render.frame > frame && dc > 0) per.push(dc);
          calls = gl.info.render.calls;
          frame = gl.info.render.frame;
          if (performance.now() < end || !per.length) requestAnimationFrame(tick);
          else {
            per.sort((a, b) => a - b);
            ok({ median: Math.round(per[per.length >> 1]), max: Math.round(per[per.length - 1]), frames: per.length });
          }
        };
        requestAnimationFrame(tick);
      }),
  );
  callsPerFrame = drawCalls.median;
  console.log(`draw calls per frame: ${JSON.stringify(drawCalls)}`);
  if (callsPerFrame > DRAW_CALL_BUDGET) errors.push(`draw calls per frame ${callsPerFrame} > budget ${DRAW_CALL_BUDGET}`);
  mark('follow');
}
// --- framing, pan, per-player views and replay (wiz-war-8ew.44) ---
const SHOTS = process.env.SHOTS; // a folder for screenshots, e.g. the art share's review/camera
const shot = async (name) => SHOTS && (await page.screenshot({ path: `${SHOTS}/${name}.png` }));
// a counter-spell prompt may cover the board: click the camera controls directly
// a page busy behind slow software-GL frames can take a while to run the click (seen past 30 s on a loaded machine)
const press = (loc) => loc.evaluate((el) => el.click(), null, { timeout: 30000 * SLOW });
// the view change commits a frame or two after the click (slow under software GL): give it a moment first
const settle = () =>
  page
    .waitForTimeout(1000)
    .then(() => page.waitForFunction(() => !window.__wizwar3d.cam.gliding, null, { timeout: 60000 }))
    .then(
      () => page.waitForTimeout(300),
      () => {},
    );
// project points into the canvas: NDC within [-1, 1] is on screen
const offscreen = (pts) =>
  page.evaluate((pts) => {
    const { camera } = window.__wizwar3d;
    camera.updateMatrixWorld();
    const V = camera.position.constructor;
    // the hand of cards fans over the bottom of the board: count what it covers as hidden
    const c = document.querySelector('.board3d canvas').getBoundingClientRect();
    const tops = [...document.querySelectorAll('.view3d .hand-row .card')]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.right > c.left && r.left < c.right && r.top < c.bottom)
      .map((r) => r.top);
    const cover = tops.length ? Math.max(0, c.bottom - Math.max(Math.min(...tops), c.top)) / c.height : 0;
    const floor = -1 + 2 * Math.min(0.4, cover);
    return pts.filter((p) => {
      const v = new V(p[0], p[1], p[2]).project(camera);
      return Math.abs(v.x) > 1 || v.y > 1 || v.y < floor;
    });
  }, pts);
const cardsIn = () => page.evaluate(() => Object.values(window.__wizwar3d.cam.playAreas()).flat());
const framing = {};
let pan = null;
const perPlayer = [];
if (part('framing')) {
  for (const size of ['390x700', '844x390', '1024x700', '1600x900']) {
    const [w, h] = size.split('x').map(Number);
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    for (const view of ['Top', 'Angled']) {
      await press(cameraButton(page, view));
      await settle();
      // a resize re-frames a frame or two later (later still under software GL): wait (bounded) for it
      const off = await until(
        async () => offscreen(await cardsIn()),
        (o) => !o.length,
        10000,
      );
      framing[`${view}@${size}`] = off.length;
      if (off.length) errors.push(`${view} at ${size}: ${off.length} play-area cards off screen`);
      await shot(`${view.toLowerCase()}-${size}`);
    }
  }
  await page.setViewportSize({ width: vw, height: vh });
  mark('framing');
}
if (part('follow')) {
  await page.setViewportSize({ width: vw, height: vh });
  await press(cameraButton(page, 'Angled'));
  await settle();
  // pan: Shift+arrows move along the table but never past the bounds
  await page
    .locator('.board3d canvas')
    .focus()
    .catch(() => {});
  for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(2500);
  pan = await page.evaluate(() => {
    const { controls, cam } = window.__wizwar3d;
    const b = cam.bounds;
    return {
      x: controls.target.x,
      z: controls.target.z,
      inside: controls.target.x >= b.x0 - 0.01 && controls.target.x <= b.x1 + 0.01 && controls.target.z >= b.z0 - 0.01 && controls.target.z <= b.z1 + 0.01,
    };
  });
  if (!pan.inside) errors.push(`pan left the bounds: ${JSON.stringify(pan)}`);
  await shot('panned');
  await press(cameraButton(page, 'Reset view'));
  await settle();
  // per-player views: the wizard and their play area in frame, announced
  const players = await page.locator('.camera-player').count();
  for (let i = 0; i < players; i++) {
    await page.keyboard.press(String(5 + i));
    await settle();
    const info = await page.evaluate(() => {
      const { cam } = window.__wizwar3d;
      return { id: cam.mode.id, slots: cam.playAreas()[cam.mode.id], wiz: cam.wizard(cam.mode.id) };
    });
    // a slow renderer may still be easing in: wait (bounded) for the whole play area to come into frame
    const off = await until(
      () => offscreen([...info.slots, ...(info.wiz ? [info.wiz] : [])]),
      (o) => !o.length,
      10000,
    );
    const said = await page.locator('.camera-bar [aria-live]').textContent();
    perPlayer.push({ id: info.id, off: off.length, said });
    if (off.length) errors.push(`player view ${info.id}: ${off.length} points off screen`);
    if (!said?.startsWith('Camera:')) errors.push(`player view ${info.id} not announced`);
    await shot(`player-${i + 1}`);
  }
  mark('players');
}
let during = null;
let away = 0;
let back = 0;
const firstPerson = {};
if (part('replay')) {
  // replay: starts slow, then returns to the view it left
  await press(cameraButton(page, 'Angled'));
  await settle();
  const before = await page.evaluate(() => window.__wizwar3d.camera.position.toArray());
  await page.evaluate(() => window.__wizwar3d.cam.testReplay());
  // software GL runs at a few frames a second: wait for the slow motion to start rather than a fixed time
  await page.waitForFunction(() => window.__wizwar3d.cam.timeScale() < 1, null, { timeout: 10000 * SLOW }).catch(() => {});
  during = await page.evaluate(() => ({ replaying: window.__wizwar3d.cam.replaying, scale: window.__wizwar3d.cam.timeScale() }));
  // the banner renders a frame after the replay starts (slow under software GL): wait for it
  const banner = await page
    .locator('.replay-banner')
    .waitFor({ timeout: 8000 * SLOW })
    .then(
      () => true,
      () => false,
    );
  if (!banner) errors.push('no replay banner');
  await page.waitForFunction(() => !window.__wizwar3d.cam.gliding, null, { timeout: 8000 * SLOW }).catch(() => {});
  away = await page.evaluate((b) => Math.hypot(...window.__wizwar3d.camera.position.toArray().map((v, i) => v - b[i])), before);
  await shot('replay');
  if (!during.replaying || !(during.scale < 1)) errors.push(`replay did not start in slow motion: ${JSON.stringify(during)}`);
  // the replay runs on timers but the glides on frames (a few a second under software GL): wait on its end, then the glide home
  await page.waitForFunction(() => !window.__wizwar3d.cam.replaying, null, { timeout: 30000 * SLOW }).catch(() => errors.push('replay did not end'));
  await settle();
  // home is the view it left, re-framed for any cards the AI played meanwhile
  const after = await until(
    () => page.evaluate(() => ({ pos: window.__wizwar3d.camera.position.toArray(), home: window.__wizwar3d.cam.pose().pos, scale: window.__wizwar3d.cam.timeScale() })),
    (a) => a.scale === 1 && Math.hypot(...a.pos.map((v, i) => v - a.home[i])) <= 0.3,
    // the camera eases on real time capped per frame (1/20 s), so at a frame or two a second the glide takes a minute
    60000,
  );
  back = Math.hypot(...after.pos.map((v, i) => v - after.home[i]));
  if (back > 0.3 || after.scale !== 1) errors.push(`replay did not return (off by ${back.toFixed(2)}, time scale ${after.scale})`);
  // Skip ends a replay at once. This replay runs for 10 minutes, so only Skip can end it: under load the page's
  // frames (and so the click and React's render after it) can take longer than a real replay's 5.2 s, which ended it
  // first and detached the Skip button mid-click (wiz-war-tx7)
  await page.evaluate(() => window.__wizwar3d.cam.testReplay(600));
  await page.waitForFunction(() => window.__wizwar3d.cam.replaying, null, { timeout: 10000 * SLOW });
  await press(page.locator('.replay-banner').getByRole('button', { name: 'Skip' }));
  const skipped = await page
    .waitForFunction(() => !window.__wizwar3d.cam.replaying, null, { timeout: 10000 * SLOW })
    .then(
      () => true,
      () => false,
    );
  if (!skipped) errors.push('Skip did not end the replay');

  // --- first person (wiz-war-8ew.45): eye height over the wizard, own figure hidden, clicks still target squares ---
  const FP_DIR = process.env.FP_SHOTS ?? fileURLToPath(new URL('../../../review/camera', import.meta.url));
  const FP_SHARE = '/Volumes/Shared_Drive/wiz-war-art/review/camera';
  mkdirSync(FP_DIR, { recursive: true });
  const fpShot = async (name) => {
    const path = `${FP_DIR}/first-person-${name}.png`;
    await page.screenshot({ path });
    if (existsSync('/Volumes/Shared_Drive/wiz-war-art')) {
      mkdirSync(FP_SHARE, { recursive: true });
      copyFileSync(path, `${FP_SHARE}/first-person-${name}.png`);
    }
  };
  await press(cameraButton(page, 'First person'));
  await settle();
  const fpPose = () =>
    page.evaluate(() => {
      const { camera, cam } = window.__wizwar3d;
      const f = cam.firstPerson();
      return { ...f, cam: camera.position.toArray(), wiz: f.id && cam.wizard(f.id) };
    });
  // the camera rides the figure as drawn: at its eyes, and the figure (once it has walked any steps the AI's pushes
  // queued) on the wizard's square. CI 47793077234 compared the camera with the square alone while the figure was
  // still walking: the camera was exactly at eye height over the drawn figure, two squares from the square
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const nearWizard = (p) => p.wiz && p.drawn && Math.abs(p.cam[1] - 0.62) < 0.05 && flat(p.cam, p.drawn) < 0.6 && flat(p.drawn, p.wiz) < 0.6;
  // entering eases in from the orbit view (slowly under software GL): wait (bounded) for the eyes
  let fpp = await until(fpPose, nearWizard, 30000);
  firstPerson.enter = fpp;
  const said = await page.locator('.camera-bar [aria-live]').textContent();
  if (said !== 'Camera: First person') errors.push(`first person not announced: ${said}`);
  if (!nearWizard(fpp)) errors.push(`first person not at the wizard's eyes: ${JSON.stringify(fpp)}`);
  if (!fpp.hidden || fpp.hidden !== fpp.id) errors.push('first person: own figure not hidden');
  await fpShot('enter');
  // drag to look around: the pitch changes and stays clamped
  // the AI keeps playing: answer any prompt (a counter-spell window, a choice) that covers the board first
  // a prompt click that timed out between press and release leaves the mouse button held: the next press is then
  // sent to the page as a move (no pointerdown), so the drag never starts. Release it first.
  const releaseMouse = async () => {
    await page.mouse.up().catch(() => {});
    await page.mouse.up({ button: 'right' }).catch(() => {});
  };
  const clearPrompts = async () => {
    for (
      let i = 0;
      i < 20 &&
      (await page
        .locator('.overlay .prompt')
        .isVisible()
        .catch(() => false));
      i++
    ) {
      const pass = page.locator('.overlay .prompt').getByRole('button', { name: /^Pass/ });
      if (await pass.isVisible().catch(() => false)) await pass.click({ timeout: 2000 }).catch(() => {});
      else {
        // pick the first option, then the first enabled button (confirm)
        await page
          .locator('.overlay .prompt input, .overlay .prompt .option, .overlay .prompt .card')
          .first()
          .click({ timeout: 1000 })
          .catch(() => {});
        await page
          .locator('.overlay .prompt button:not([disabled])')
          .last()
          .click({ timeout: 2000 })
          .catch(() => {});
      }
      await page.waitForTimeout(500);
    }
  };
  await clearPrompts();
  // start the drags on bare canvas (not under the hand of cards or the camera bar)
  const findGrip = () =>
    page.evaluate(() => {
      const c = document.querySelector('.board3d canvas').getBoundingClientRect();
      for (let fy = 0.3; fy < 0.9; fy += 0.05)
        for (const fx of [0.5, 0.35, 0.65]) {
          const x = c.left + c.width * fx,
            y = Math.max(0, c.top) + (Math.min(innerHeight, c.bottom) - Math.max(0, c.top)) * fy;
          if (document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
        }
      return null;
    });
  // a dice roll (the AI's attack) covers the board with its skip button until the die lands: skip it and look again
  let grip = null;
  for (let i = 0; i < 10 && !(grip = await findGrip()); i++) {
    await clearPrompts();
    await page
      .locator('.dice-skip')
      .first()
      .click({ timeout: 1000 })
      .catch(() => {});
    await page.waitForTimeout(500);
  }
  if (!grip)
    throw new Error(
      `first person: no bare canvas to drag on (${await page.evaluate(() => {
        const c = document.querySelector('.board3d canvas').getBoundingClientRect();
        const el = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
        return `canvas ${JSON.stringify(c)} centre ${el?.tagName}.${el?.className}: ${document.querySelector('.overlay')?.innerHTML.slice(0, 600)}`;
      })}; ${JSON.stringify(errors)})`,
    );
  // the AI keeps playing (cards dealt into the hand, prompts): a grip found a moment ago may be covered by now, so
  // check the point again right before pressing, judge each try against the pose just before it, and retry
  const bareAt = (g) => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', g);
  let looked = fpp;
  // (a counter-spell prompt can open at any time and cover the whole board for its 30 s window: answer it and retry)
  let covered = null;
  const probe = [];
  for (let i = 0, tries = 0; i < 30 && tries < 4; i++) {
    await clearPrompts();
    const g = (await findGrip()) ?? grip;
    if (!(await bareAt(g))) {
      covered = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return `${el?.tagName}.${el?.className}`;
      }, g);
      await page.waitForTimeout(1000);
      continue;
    }
    tries++;
    // an auto-replay (the AI's attack) takes the camera out of first person for a while: drag once it's back
    await page.waitForFunction(() => !window.__wizwar3d.cam.replaying, null, { timeout: 20000 }).catch(() => {});
    fpp = await fpPose();
    await page.evaluate(() => {
      window.__ev = [];
      if (!window.__evOn) {
        window.__evOn = 1;
        for (const t of ['pointerdown', 'pointermove', 'pointerup']) window.addEventListener(t, (e) => window.__ev?.push(`${t[7]}${e.buttons}${e.target.tagName[0]}`), true);
      }
    });
    await releaseMouse();
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x + 120, g.y + 2000, { steps: 8 });
    await page.mouse.up();
    probe.push(await page.evaluate(() => ({ ev: window.__ev.join(' '), fp: window.__wizwar3d.cam.firstPerson(), mode: window.__wizwar3d.cam.mode, rep: window.__wizwar3d.cam.replaying })));
    // down as far as it goes (an earlier try may already have reached the -1.1 clamp) and turned
    const tilted = (p) => (p.pitch < fpp.pitch || p.pitch <= -1.1 + 1e-6) && p.look !== fpp.look;
    looked = await until(fpPose, tilted, 5000);
    if (tilted(looked)) break;
  }
  if (!(looked.pitch < -0.5) || looked.pitch < -1.11 || looked.look === fpp.look)
    errors.push(`drag did not look around: ${JSON.stringify(looked)} (last cover: ${covered}; probe ${JSON.stringify(probe)})`);
  await fpShot('look');
  // and the other way: dragging up stops at the upward clamp
  // the AI keeps playing (new cards in hand, prompts): find bare canvas again for each try
  for (let i = 0; i < 3; i++) {
    await clearPrompts();
    const g = (await findGrip()) ?? grip;
    await releaseMouse();
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x, g.y - 4000, { steps: 10 });
    await page.mouse.up();
    if ((await fpPose()).pitch > 0.49) break;
  }
  const lookedUp = await until(fpPose, (p) => p.pitch > 0.49, 5000);
  if (!(lookedUp.pitch > 0.49 && lookedUp.pitch <= 0.5 + 1e-6)) errors.push(`upward tilt not clamped at 0.5: ${lookedUp.pitch}`);
  firstPerson.pitchRange = [looked.pitch, lookedUp.pitch];
  await page.keyboard.press('0');
  await settle();
  // the camera rides the figure's glide: wait (bounded) for it to arrive at the wizard's eyes. By now the seat has
  // timed out and the AI plays it: on its turns the wizard may walk on (since the Drag-exposure term, wiz-war-rkc7, it
  // steps off sight lines to its treasure), so allow for a turn's worth of steps before the figure is still again
  fpp = await until(fpPose, nearWizard, 20000);
  firstPerson.afterMove = fpp;
  if (!nearWizard(fpp)) errors.push(`first person did not follow the wizard: ${JSON.stringify(fpp)}`);
  await fpShot('moved');
  // a replay leaves first person for its cinematic angle and comes back
  await page.evaluate(() => window.__wizwar3d.cam.testReplay());
  await page.waitForFunction(() => window.__wizwar3d.cam.replaying, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const mid = await fpPose();
  await fpShot('replay');
  if (mid.hidden) errors.push('first person: own figure hidden during the replay');
  await page.waitForFunction(() => !window.__wizwar3d.cam.replaying, null, { timeout: 20000 }).catch(() => errors.push('first-person replay did not end'));
  await settle();
  fpp = await until(fpPose, (p) => nearWizard(p) && p.hidden === p.id, 30000);
  firstPerson.afterReplay = fpp;
  if (!nearWizard(fpp) || fpp.hidden !== fpp.id) errors.push(`first person did not return after the replay: ${JSON.stringify(fpp)}`);
  await fpShot('return');
  // and back out: Angled restores the orbit view and shows the figure
  await press(cameraButton(page, 'Angled'));
  await settle();
  const out = await until(fpPose, (p) => !p.hidden && p.cam[1] >= 3, 10000);
  if (out.hidden || out.cam[1] < 3) errors.push(`leaving first person did not restore the view: ${JSON.stringify(out)}`);
  await fpShot('exit');
  mark('replay');
}

const result = {
  framing,
  pan,
  perPlayer,
  firstPerson,
  replay: { during, away: +away.toFixed(2), back: +back.toFixed(2) },
  timings,
  frames: samples.length,
  callsPerFrame,
  maxStepUnits: Math.max(0, ...jumps.map((j) => j.dist)),
  jumps: jumps.slice(0, 10),
  errors,
};
console.log(JSON.stringify(result));
await browser.close();
if (jumps.length || errors.length) process.exit(1);

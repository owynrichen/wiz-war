// Library: browse sections, search, open a card, play a wizard animation and a spell effect, open a board
// sector and layout, and follow a deep link. Usage: BASE=http://localhost:3000 node e2e/library.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const check = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${what}: ${String(e.message).split('\n')[0]}`);
  }
};
/** Stop a voice line if it is still playing: checked and pressed in one go, since it may end in between (wiz-war-830.7.5.20). */
const stopLine = (pg) => pg.evaluate(() => [...document.querySelectorAll('.sound-viz button')].find((b) => /^■/.test(b.textContent ?? ''))?.click());

await page.goto(`${base}/?view=2d`);
await page.getByRole('button', { name: 'Library' }).click();
await check('cards list', () => page.locator('.library-item').first().waitFor({ timeout: 15000 }));
await check('search', async () => {
  await page.getByLabel('Search').fill('fireball');
  await page.locator('.library-item', { hasText: 'Fireball' }).first().click();
  await page.locator('.library-detail h2', { hasText: 'Fireball' }).waitFor({ timeout: 15000 });
  await page.locator('.library-detail img.library-art').waitFor({ timeout: 15000 });
  if (!(await page.locator('.art-table').isVisible())) throw new Error('no art status');
  if (!new URL(page.url()).pathname.startsWith('/library/cards/')) throw new Error(`url ${page.url()}`);
});
await check('related effect link', async () => {
  await page.locator('.library-detail a', { hasText: 'Spell effect' }).click();
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Play effect' }).click();
});
await page.getByLabel('Search').fill('');
await check('wizard animation', async () => {
  await page.getByRole('button', { name: /^Wizards & forms/ }).click();
  await page
    .locator('.library-item')
    .filter({ has: page.locator('span', { hasText: /^Wizard$/ }) })
    .click();
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'punch', exact: true }).click();
  if ((await page.getByRole('button', { name: 'punch', exact: true }).getAttribute('aria-pressed')) !== 'true') throw new Error('clip not selected');
  await page.waitForTimeout(1000);
  const png = await page.locator('.library-stage canvas').screenshot();
  if (png.length < 4_000) throw new Error(`preview looks blank (${png.length} bytes)`);
  // ...and how the 2D board draws it: the model seen from above (wiz-war-8ew.31)
  await page.locator('.library-2d img').waitFor({ timeout: 20000 });
  // ...inside its tile, centred, and not over its caption or the text around it (wiz-war-pr6b: styles once only
  // loaded with the look picker)
  const bad = await page.evaluate(() => {
    const r = (el) => el.getBoundingClientRect();
    const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
    const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const tile = document.querySelector('.library-2d-tile');
    const img = tile?.querySelector('img');
    if (!tile || !img) return 'no tile';
    const t = r(tile);
    if (getComputedStyle(tile).position !== 'relative') return 'tile unstyled';
    if (!inside(r(img), t) || !inside(r(tile.querySelector('.library-2d-square')), t)) return 'render outside its tile';
    const texts = [document.querySelector('.library-2d figcaption'), ...document.querySelectorAll('.library-detail p, .library-detail h2')];
    return texts.some((el) => el && el.closest('.library-2d-tile') !== tile && hit(r(el), t)) ? 'render overlaps text' : '';
  });
  if (bad) throw new Error(`2D render layout: ${bad}`);
});
await check('board sector and layout', async () => {
  await page.getByRole('button', { name: /^Board/ }).click();
  await page.locator('.library-item', { hasText: 'side A' }).first().click();
  await page.locator('.library-detail img.library-art').waitFor({ timeout: 15000 });
  await page.locator('.library-item', { hasText: '4-player layout' }).click();
  await page.locator('.library-layout svg.board').waitFor({ timeout: 15000 });
});
await check('art filter', async () => {
  // on the Board section every 3D piece is approved; tokens drawn from a model (sealed door, created wall,
  // rubble) share its approval (wiz-war-8ew.31); the painted sector floors (approved too) are listed alongside
  await page.getByLabel('Art status').selectOption('approved');
  const approved = (await page.locator('.library-item').allInnerTexts()).join('\n');
  const want = ['Printed wall,', 'cracked', 'broken', 'Column', 'Portal', 'Door', 'Created wall', 'Rubble'];
  const pieces = await page.locator('.library-item', { has: page.locator('.library-icon') }).count();
  if (pieces !== 16 || want.some((w) => !approved.includes(w))) throw new Error(`approved filter should list all sixteen 3D board pieces (eight plus the b/c looks); got ${JSON.stringify(approved)}`);
  await page.getByLabel('Art status').selectOption('all');
});
await check('deep link', async () => {
  await page.goto(`${base}/library/objects/treasure`);
  await page.locator('.library-detail h2', { hasText: 'Treasure' }).waitFor({ timeout: 15000 });
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
});
await check('tutorial guide', async () => {
  // the guide wizard (wiz-war-3e3.4.2.7): its clips and mouth shapes play on the same component the overlay uses
  await page.goto(`${base}/library/wizards/guide`);
  await page.locator('.library-detail h2', { hasText: 'Tutorial guide' }).waitFor({ timeout: 15000 });
  await page.locator('.guide-wizard canvas').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'wave', exact: true }).click();
  await page.getByRole('button', { name: 'A (ah)', exact: true }).click();
  if ((await page.getByRole('button', { name: 'wave', exact: true }).getAttribute('aria-pressed')) !== 'true') throw new Error('clip not selected');
  await page.waitForTimeout(1500);
  const png = await page.locator('.guide-wizard canvas').screenshot(process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/library-guide.png` } : {});
  if (png.length < 4_000) throw new Error(`guide looks blank (${png.length} bytes)`);
});
await check('table artifact', async () => {
  // one node of the shared artifact kit model, fitted to the stage (wiz-war-8ew.43.1)
  await page.goto(`${base}/library/table/artifact-orrery`);
  await page.locator('.library-detail h2', { hasText: 'Brass orrery' }).waitFor({ timeout: 15000 });
  await page.locator('.library-stage canvas').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  const png = await page.locator('.library-stage canvas').screenshot(process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/library-artifact-orrery.png` } : {});
  if (png.length < 4_000) throw new Error(`preview looks blank (${png.length} bytes)`);
});
// the audio visualisers (wiz-war-nzy.9): audio is muted under webdriver, so the spectrum falls back to the clip's own
// spectrum at the playhead; both canvases must have drawn something
const inked = (sel) =>
  page
    .locator(sel)
    .first()
    .evaluate((c) => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return n;
    });
await check('sound visualisers', async () => {
  await page.goto(`${base}/library/sounds/ui-toast`);
  await page.locator('.sound-viz[data-ready]').first().waitFor({ timeout: 20000 });
  await page.locator('.sound-viz button').first().click();
  await page.locator('.sound-viz[data-playing]').first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(400);
  const wave = await inked('.sound-viz-wave');
  const spec = await inked('.sound-viz-spectrum');
  if (wave < 50 || spec < 50) throw new Error(`visualisers look blank (wave ${wave}, spectrum ${spec} pixels)`);
  if (!/seconds/.test(await page.locator('.sound-viz-text').first().innerText())) throw new Error('no text alternative');
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-sound-ui-toast.png` });
});
await check('music visualisers', async () => {
  await page.goto(`${base}/library/music/music-menu`);
  await page.locator('.sound-viz[data-ready]').first().waitFor({ timeout: 30000 });
  const slider = page.getByRole('slider').first();
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.locator('.sound-viz[data-playing]').first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(600);
  const spec = await inked('.sound-viz-spectrum');
  if (spec < 50) throw new Error(`spectrum looks blank (${spec} pixels)`);
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-music-menu.png` });
  await page.locator('.sound-viz button', { hasText: 'Stop' }).click();
});
await check('visualisers with reduced motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${base}/library/music/music-menu`);
  await page.locator('.sound-viz[data-ready]').first().waitFor({ timeout: 30000 });
  await page.locator('.sound-viz button', { hasText: 'Play' }).click();
  await page.locator('.sound-viz-text', { hasText: / of / }).waitFor({ timeout: 5000 });
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-music-reduced-motion.png` });
  await page.locator('.sound-viz button', { hasText: 'Stop' }).click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});
await check('tutorial voice', async () => {
  // audio is muted under webdriver, so the playhead runs on the wall clock and the mouth follows the viseme data
  await page.goto(`${base}/library/cards`);
  await page.getByRole('button', { name: /^Tutorial voice/ }).click();
  await page.locator('.library-voice-caption').first().waitFor({ timeout: 15000 });
  if (!/\d s/.test(await page.locator('.library-item').first().innerText())) throw new Error('no duration in the list');
  // the longest line (15 s), so a slow software renderer still has time to show the mouth moving
  await page.locator('.library-item', { hasText: 'Wizards can see through portals' }).click();
  await page.locator('.library-voice-stage canvas').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.locator('.sound-viz[data-ready]').waitFor({ timeout: 20000 });
  // the guide must not flash while it speaks (wiz-war-nzy): sample how much of its canvas is drawn every frame, and
  // tag the canvas element to prove it is never remounted
  await page.locator('.library-voice-stage canvas').evaluate((c) => {
    c.dataset.e2eTag = 'guide';
    const off = document.createElement('canvas');
    off.width = off.height = 48;
    const g = off.getContext('2d', { willReadFrequently: true });
    window.__guideInk = [];
    const loop = () => {
      const now = document.querySelector('.library-voice-stage canvas');
      if (!now) window.__guideInk.push(-1);
      else {
        g.clearRect(0, 0, 48, 48);
        g.drawImage(now, 0, 0, 48, 48);
        const d = g.getImageData(0, 0, 48, 48).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 16) n++;
        window.__guideInk.push(n);
      }
      if (window.__guideInk.length < 4000) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => Math.max(...window.__guideInk));
  if (before < 100) throw new Error(`guide canvas blank before speaking (${before} pixels)`);
  // whether a spoken word is ever marked, recorded as it happens (a slow runner may reach the end of the line first)
  await page.evaluate(() => {
    window.__marked = false;
    const bubble = document.querySelector('.library-voice-bubble') ?? document.body;
    new MutationObserver(() => (window.__marked ||= !!document.querySelector('.library-voice-bubble .on'))).observe(bubble, { subtree: true, attributes: true, childList: true });
  });
  await page.locator('.sound-viz button', { hasText: /^▶/ }).click();
  await page
    .locator('.library-voice-stage[data-talking]')
    .waitFor({ timeout: 10000 })
    .catch(() => {
      throw new Error('guide not talking');
    });
  const shapes = new Set();
  for (let i = 0; i < 25; i++) {
    shapes.add(await page.locator('.library-voice-stage').getAttribute('data-viseme'));
    await page.waitForTimeout(80);
  }
  if (shapes.size < 3) throw new Error(`mouth barely moved: ${[...shapes].join(', ')}`);
  const ink = await page.evaluate(() => window.__guideInk);
  const low = Math.min(...ink);
  if (low < before * 0.6) throw new Error(`guide flashed while speaking: ${low} of ${before} pixels drawn in a frame (${ink.length} frames sampled)`);
  if ((await page.locator('.library-voice-stage canvas').getAttribute('data-e2e-tag')) !== 'guide') throw new Error('guide canvas was remounted while speaking');
  if (!(await page.evaluate(() => window.__marked || !!document.querySelector('.library-voice-bubble .on')))) throw new Error('no spoken word marked');
  const wave = await inked('.sound-viz-wave');
  const spec = await inked('.sound-viz-spectrum');
  if (wave < 50 || spec < 50) throw new Error(`visualisers look blank (wave ${wave}, spectrum ${spec} pixels)`);
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-voice-speaking.png` });
  // stop (unless the line already ended under a slow software renderer); the guide goes back to idle either way
  await stopLine(page);
  await page
    .locator('.library-voice-stage:not([data-talking])')
    .waitFor({ timeout: 10000 })
    .catch(() => {
      throw new Error('guide still talking after stop');
    });
  if ((await page.locator('.library-voice-stage').getAttribute('data-viseme')) !== 'rest') throw new Error('mouth not at rest after stop');
  if (!/LibriVox/.test(await page.locator('.library-voice-credits').innerText())) throw new Error('no reference credit');
  if (process.env.SHOT_DIR) await page.locator('.library').screenshot({ path: `${process.env.SHOT_DIR}/library-voice-list.png` });
});
await check('tutorial voice with reduced motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${base}/library/voice/${encodeURIComponent('tutorial.basic.counter.say')}`);
  await page.locator('.sound-viz[data-ready]').waitFor({ timeout: 20000 });
  await page.locator('.sound-viz button', { hasText: /^▶/ }).click();
  await page.locator('.sound-viz-text', { hasText: / of / }).waitFor({ timeout: 5000 });
  for (let i = 0; i < 5; i++) {
    if ((await page.locator('.library-voice-stage').getAttribute('data-viseme')) !== 'rest') throw new Error('mouth moved under reduced motion');
    await page.waitForTimeout(150);
  }
  if (process.env.SHOT_DIR) await page.locator('.library-detail').screenshot({ path: `${process.env.SHOT_DIR}/library-voice-reduced-motion.png` });
  await stopLine(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});
await check('back to lobby', async () => {
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 15000 });
});
// phones, portrait and landscape (wiz-war-830.7.5.6.6): the list and the detail are separate screens; a chosen
// entry's preview is in the first viewport, and Back returns to the list where it was with the entry marked
for (const [w, h] of [
  [390, 844],
  [844, 390],
]) {
  const tag = `${w}x${h}`;
  const phone = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  phone.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
  // the preview's top is on screen (polled: art and canvases size themselves once loaded)
  const inView = async (loc) => {
    for (let i = 0; i < 20; i++) {
      const ok = await loc.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.top < innerHeight && r.height > 0;
      });
      if (ok) return true;
      await phone.waitForTimeout(150);
    }
    return false;
  };
  const scrollPos = () => phone.evaluate(() => (document.querySelector('main.library')?.scrollTop ?? 0) + scrollY);
  await check(`${tag} list then detail`, async () => {
    await phone.goto(`${base}/library/cards`);
    await phone.locator('.library-item').first().waitFor({ timeout: 15000 });
    if (await phone.locator('.library-detail').count()) throw new Error('detail shown beside the list');
    if (await phone.getByLabel('Search', { exact: true }).count()) throw new Error('search should start collapsed');
    // well down the list
    const item = phone.locator('.library-item').nth(24);
    await item.scrollIntoViewIfNeeded();
    const name = (await item.locator('span').first().innerText()).trim();
    const tileTop = () => item.evaluate((el) => el.getBoundingClientRect().top);
    // the list's lazy art settles before the tap: wait until the tile stops moving
    let topBefore = await tileTop();
    for (let i = 0; i < 20; i++) {
      await phone.waitForTimeout(400);
      const now = await tileTop();
      if (now === topBefore) break;
      topBefore = now;
    }
    const before = await scrollPos();
    if (before < 200) throw new Error(`list did not scroll (${before})`);
    if (process.env.SHOT_DIR) await phone.screenshot({ path: `${process.env.SHOT_DIR}/library-phone-${tag}-list.png` });
    // the list keeps the tile where it was when tapped: Playwright's click can scroll it first (an actionability retry
    // on a busy runner re-scrolls it into view), so take its place at the moment of the tap, not before
    await item.evaluate((el) => window.addEventListener('click', () => (window.__tapTop = el.getBoundingClientRect().top), { capture: true, once: true }));
    await item.click();
    topBefore = (await phone.evaluate(() => window.__tapTop)) ?? topBefore;
    await phone.locator('.library-detail h2', { hasText: name }).waitFor({ timeout: 15000 });
    const art = phone.locator('.library-detail .library-art').first();
    await art.waitFor({ timeout: 15000 });
    if (!(await inView(art))) throw new Error('preview not in the first viewport');
    if (process.env.SHOT_DIR) await phone.screenshot({ path: `${process.env.SHOT_DIR}/library-phone-${tag}-detail.png` });
    await phone.getByRole('button', { name: 'Back to Cards' }).click();
    await phone.locator('.library-item.on').waitFor({ timeout: 5000 });
    await phone.waitForTimeout(800);
    // the list's lazy art can still be settling on a slow runner: wait until the tile holds still (as before the tap)
    let topAfter = await tileTop();
    for (let i = 0; i < 20 && Math.abs(topAfter - topBefore) > 4; i++) {
      await phone.waitForTimeout(400);
      const now = await tileTop();
      if (now === topAfter) break;
      topAfter = now;
    }
    if (Math.abs(topAfter - topBefore) > 4) throw new Error(`entry at ${topAfter}px after Back, was ${topBefore}px`);
    if (!(await phone.locator('.library-item.on').innerText()).includes(name)) throw new Error('selection not kept');
  });
  await check(`${tag} sections and filters`, async () => {
    await phone.getByRole('combobox', { name: /^Section/ }).selectOption('wizards');
    await phone.locator('.library-item', { hasText: 'Wizard' }).first().waitFor({ timeout: 5000 });
    await phone.getByRole('button', { name: 'Search and filters' }).click();
    await phone.getByLabel('Search', { exact: true }).fill('wizard');
    await phone.getByLabel('Art status').waitFor({ timeout: 5000 });
  });
  await check(`${tag} deep link 3D`, async () => {
    await phone.goto(`${base}/library/objects/treasure`);
    const stage = phone.locator('.library-stage canvas');
    await stage.waitFor({ timeout: 20000 });
    if (!(await inView(stage))) throw new Error('3D preview not in the first viewport');
    await phone.waitForTimeout(1000);
    if (process.env.SHOT_DIR) await phone.screenshot({ path: `${process.env.SHOT_DIR}/library-phone-${tag}-treasure.png` });
    await phone.getByRole('button', { name: 'Back to Tokens & objects' }).click();
    await phone.locator('.library-item').first().waitFor({ timeout: 5000 });
    if (!new URL(phone.url()).pathname.endsWith('/library/objects')) throw new Error(`url ${phone.url()}`);
  });
  await check(`${tag} sound`, async () => {
    await phone.goto(`${base}/library/sounds/ui-toast`);
    const viz = phone.locator('.sound-viz').first();
    await viz.waitFor({ timeout: 20000 });
    if (!(await inView(viz))) throw new Error('sound preview not in the first viewport');
  });
  await phone.close();
}
// tablets (wiz-war-830.7.5.17): an entry well down the list, once selected, shows its preview without scrolling;
// portrait uses the phone list-then-detail flow, landscape keeps the list beside a preview that stays in view
for (const [w, h] of [
  [768, 1024],
  [820, 1180],
  [1024, 768],
  [1180, 820],
]) {
  const tag = `${w}x${h}`;
  await check(`${tag} tablet preview in view`, async () => {
    const tab = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
    tab.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await tab.goto(`${base}/library/cards`);
    await tab.locator('.library-item').first().waitFor({ timeout: 15000 });
    const item = tab.locator('.library-item').nth(30);
    await item.scrollIntoViewIfNeeded();
    const name = (await item.locator('span').first().innerText()).trim();
    await item.click();
    await tab.locator('.library-detail h2', { hasText: name }).waitFor({ timeout: 15000 });
    const art = tab.locator('.library-detail .library-art').first();
    await art.waitFor({ timeout: 15000 });
    let ok = false;
    for (let i = 0; i < 20 && !ok; i++) {
      ok = await art.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.top < innerHeight - 40 && r.height > 0 && r.left >= 0 && r.right <= innerWidth + 1;
      });
      if (!ok) await tab.waitForTimeout(150);
    }
    if (!ok) throw new Error('preview not in the first viewport');
    if (h < w && !(await tab.locator('.library-list').count())) throw new Error('landscape: list not beside the preview');
    if (process.env.SHOT_DIR) {
      await tab.waitForTimeout(1500);
      await tab.screenshot({ path: `${process.env.SHOT_DIR}/library-tablet-${tag}.png` });
    }
    await tab.close();
  });
}
// the section picker stays reachable on phones and tablets (wiz-war-3e3.4.5): at the bottom of the longest list the
// floating "Sections" button brings the picker back, and switching sections works
for (const [w, h] of [
  [390, 844],
  [844, 390],
  [768, 1024],
  [1024, 768],
]) {
  await check(`${w}x${h} picker reachable`, async () => {
    const pg = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 800 || h < 500 });
    await pg.goto(`${base}/library/cards`);
    await pg.locator('.library-item').first().waitFor({ timeout: 15000 });
    await pg.locator('.library-item').last().scrollIntoViewIfNeeded();
    await pg.waitForTimeout(400);
    const picker = pg.getByRole('combobox', { name: /^Section/ });
    if (await picker.count()) {
      if (!(await pg.locator('.sections-jump').isVisible())) throw new Error('no Sections button after scrolling down');
      await pg.locator('.sections-jump').click();
      await pg.waitForTimeout(400);
      const box = await picker.boundingBox();
      if (!box || box.y < 0 || box.y + box.height > h) throw new Error(`picker off screen: ${JSON.stringify(box)}`);
      await picker.selectOption('wizards');
    } else {
      const btn = pg.locator('.library-nav .menu-item', { hasText: 'Wizards' });
      if (!(await btn.isVisible())) throw new Error('section list not visible');
      await btn.click();
    }
    await pg.locator('.library-item', { hasText: 'Wizard' }).first().waitFor({ timeout: 5000 });
    await pg.close();
  });
}
// the Malefic Curses section (wiz-war-pjh.3): schools, cards, markers with their 3D models, rules notes; desktop and phone
for (const [w, h] of [
  [1440, 900],
  [390, 844],
]) {
  await check(`${w}x${h} Malefic Curses section`, async () => {
    const pg = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: w < 800, isMobile: w < 800 });
    pg.on('pageerror', (e) => errors.push(e.message));
    await pg.goto(`${base}/library/malefic-curses`);
    for (const name of ['Hexcraft', 'Hex of Pain', 'Boneyard', 'Flash energy']) await pg.locator('.library-item', { hasText: name }).first().waitFor({ timeout: 15000 });
    await pg.goto(`${base}/library/malefic-curses/school-hexcraft`);
    await pg.locator('.library-detail h2', { hasText: 'Hexcraft' }).waitFor({ timeout: 15000 });
    await pg.locator('.library-detail a', { hasText: 'Hex of Pain' }).first().click();
    await pg.locator('.library-detail h2', { hasText: 'Hex of Pain' }).waitFor({ timeout: 10000 });
    await pg.goto(`${base}/library/malefic-curses/hex-of-pain`);
    await pg.locator('.library-detail .library-stage, .library-detail canvas').first().waitFor({ timeout: 20000 });
    await pg.goto(`${base}/library/malefic-curses/rule-random-energy`);
    await pg.locator('.library-detail p', { hasText: 'one die of energy' }).first().waitFor({ timeout: 10000 });
    // the note shows its card's illustration, lazy, with alt text (wiz-war-eqnq)
    const art = pg.locator('.library-detail img.library-note-art');
    await art.waitFor({ timeout: 10000 });
    if ((await art.getAttribute('loading')) !== 'lazy' || !(await art.getAttribute('alt'))) throw new Error('note art needs loading=lazy and alt text');
    await pg.locator('.library-rules-link').click();
    await pg.locator('.rules-body h2', { hasText: 'Malefic Curses expansion' }).waitFor({ timeout: 15000 });
    if (!new URL(pg.url()).hash.startsWith('#maleficCurses-p')) throw new Error(`rules link should open the note's paragraph: ${pg.url()}`);
    // the base Library is unchanged: the cards section still lists the base schools first
    await pg.goto(`${base}/library/cards`);
    await pg.locator('.library-item', { hasText: 'Fireball' }).first().waitFor({ timeout: 15000 });
    await pg.close();
  });
}
// the Left out section (wiz-war-420k.15): reasons, search, cross-links to the 8th edition card; desktop, tablet, phone
for (const [w, h] of [
  [1440, 900],
  [820, 1180],
  [390, 844],
]) {
  await check(`${w}x${h} Left out section`, async () => {
    const pg = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: w < 800, isMobile: w < 800 });
    pg.on('pageerror', (e) => errors.push(e.message));
    await pg.goto(`${base}/library/left-out`);
    for (const name of ['Blunt', 'Speed', 'Illusion Wall', 'Six players']) await pg.locator('.library-item', { hasText: name }).first().waitFor({ timeout: 15000 });
    if (!(await pg.locator('#library-filters').isVisible())) await pg.locator('.library-phone-controls .chip').click();
    await pg.locator('#library-filters input[type=search]').fill('large rock');
    await pg.locator('.library-item', { hasText: 'Throwing Star' }).waitFor({ timeout: 5000 });
    if (await pg.locator('.library-item', { hasText: 'Blunt' }).count()) throw new Error('search did not filter');
    await pg.goto(`${base}/library/left-out/card-throwing-star`);
    await pg.locator('.library-detail p', { hasText: 'Large Rock already is that card' }).waitFor({ timeout: 10000 });
    await pg.locator('.library-detail a', { hasText: 'Large Rock' }).first().click();
    await pg.locator('.library-detail h2', { hasText: 'Large Rock' }).waitFor({ timeout: 10000 });
    await pg.close();
  });
}
console.log(JSON.stringify({ errors }));
await browser.close();
if (errors.length) process.exit(1);

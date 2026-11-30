// Assembles the painted-3 (Emerald) mock-ups from the 2x WebP kit, screenshots them with Playwright, and measures how
// much of the screen the board and the hand cover.   node specs/007-ui-redesign/painted-3/mock.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'mockups');
mkdirSync(out, { recursive: true });
const ill = '../../../../assets/cards/illustrations';
const K = '../kit';

const css = `
* { box-sizing: border-box; margin: 0; }
body { width: 100vw; height: 100vh; overflow: hidden; position: relative; font-family: Georgia, serif; font-weight: bold;
  color: #3e2a12; background: url(${K}/bg-game.webp) center/cover; }
/* panel: 9-slice frame + overlay ornaments */
.panel { position: absolute; border: 16px solid transparent; border-image: url(${K}/frame.webp) 32 fill / 16px stretch;
  filter: drop-shadow(0 10px 14px #2a1c0a55); padding: 10px 14px; }
.orn { position: absolute; pointer-events: none; background: center/contain no-repeat; }
.orn.tl, .orn.tr { width: 80px; height: 80px; top: -30px; background-image: url(${K}/corner.webp); }
.orn.tl { left: -30px; } .orn.tr { right: -30px; transform: scaleX(-1); }
.orn.bl, .orn.br { width: 80px; height: 80px; bottom: -30px; background-image: url(${K}/corner.webp); }
.orn.bl { left: -30px; transform: scaleY(-1); } .orn.br { right: -30px; transform: scale(-1); }
.orn.clasp { width: 120px; height: 40px; top: -32px; left: 50%; margin-left: -60px; background-image: url(${K}/clasp.webp); }
/* button: horizontal 3-slice, ends fixed, middle stretched; sprigs overlaid on both ends */
.btn { position: relative; display: grid; place-items: center; height: 54px; min-width: 120px; padding: 0 8px;
  border-style: solid; border-width: 0 32px; border-image: url(${K}/btn-normal.webp) 0 64 fill / 0 32px stretch;
  color: #fffbe8; font-size: 22px; text-shadow: 0 2px 0 #0a3a1f, 0 0 8px #000a; white-space: nowrap; }
.btn.hover { border-image-source: url(${K}/btn-hover.webp); }
.btn.pressed { border-image-source: url(${K}/btn-pressed.webp); padding-top: 3px; }
.btn.off { border-image-source: url(${K}/btn-disabled.webp); color: #f2eee6; text-shadow: 0 1px 0 #0006; }
.btn::before, .btn::after { content: ''; position: absolute; width: 46px; height: 38px; top: -16px;
  background: url(${K}/btn-cap.webp) center/contain no-repeat; }
.btn::before { left: -40px; } .btn::after { right: -40px; transform: scaleX(-1); }
.btn.off::before, .btn.off::after { filter: grayscale(1) opacity(.6); }
/* edge tab: vertical 9-slice, vine rims tile; gem pull overlaid */
.tab { position: absolute; width: 50px; height: 170px; border-style: solid; border-width: 24px 16px;
  border-image: url(${K}/tab.webp) 48 32 fill / 24px 16px round; filter: drop-shadow(0 6px 8px #2a1c0a55); }
.tab span { position: absolute; left: 50%; top: 56%; transform: translate(-50%, -50%) rotate(-90deg); font-size: 15px;
  white-space: nowrap; color: #1f5a3a; }
.tab.r span { transform: translate(-50%, -50%) rotate(90deg); }
.tab::after { content: ''; position: absolute; width: 40px; height: 27px; left: 50%; top: -30px; margin-left: -20px;
  background: url(${K}/gem-pull.webp) center/contain no-repeat; }
.por { position: relative; width: 56px; height: 56px; }
.por img { position: absolute; z-index: 1; inset: 7px; width: 42px; height: 42px; border-radius: 50%; object-fit: cover; }
.por::after { content: ''; position: absolute; inset: -2px; background: url(${K}/portrait-ring.webp) center/contain no-repeat; }
.por b { position: absolute; right: -6px; bottom: -4px; z-index: 1; background: #b81c28; color: #fff; font-size: 12px;
  border-radius: 9px; padding: 1px 5px; box-shadow: 0 0 0 2px #e8c470; }
/* board viewport and hand */
.board { position: absolute; overflow: hidden; border-radius: 10px; box-shadow: 0 0 0 3px #c89a42, 0 0 0 5px #6a4818, 0 18px 40px #2a1c0a66;
  background: #2c2620; }
.board .map { position: absolute; display: grid; grid-template-columns: repeat(2, var(--s)); }
.board .map img { width: var(--s); height: var(--s); display: block; }
.hand { position: absolute; left: 50%; bottom: var(--hb, 40px); }
.card { position: absolute; width: var(--cw); height: calc(var(--cw) * 1.45); left: calc(var(--cw) / -2); bottom: 0;
  transform-origin: 50% 260%; border-radius: 10px; background: #f6ecd2; padding: 6px; text-align: center;
  font-size: calc(var(--cw) * .1); box-shadow: 0 0 0 2px #c89a42, 0 8px 16px #0006; }
.card img { width: 100%; height: 38%; object-fit: cover; border-radius: 5px; margin: 4px 0; }
.card p { font-weight: normal; font-size: calc(var(--cw) * .078); text-align: start; line-height: 1.2; }
.card.sel { box-shadow: 0 0 0 3px #ffd56a, 0 0 22px #ffcf5a; }
.log div { font-weight: normal; font-size: 16px; padding: 6px 0; border-bottom: 1px solid #c89a4288; }
`;

const wiz = [['fire-cloak', 15], ['waterbolt', 11], ['gnome-form', 7], ['lightning-bolt', 13]];
const handCards = [['Fireball', 'fireball', 'Deal 4 damage to a wizard in sight.'], ['Lightning', 'lightning-bolt', 'Deal 3 damage; it bounces.'],
  ['Shield', 'shield', 'Block one attack this turn.'], ['Teleport', 'teleport', 'Move to any empty square.'],
  ['Stone Dead', 'stone-dead', 'Turn a creature to stone.'], ['Zot', 'zot', 'A small zap: 1 damage.'], ['Fog', 'fog', 'Block line of sight.']];
const orn = (clasp = true) => `<i class="orn tl"></i><i class="orn tr"></i><i class="orn bl"></i><i class="orn br"></i>${clasp ? '<i class="orn clasp"></i>' : ''}`;
const map = (s, x, y) => `<div class="map" style="--s:${s}px;left:${x}px;top:${y}px">${['red-A', 'blue-B', 'green-A', 'yellow-B'].map((b) => `<img src="../src/${b}.webp">`).join('')}</div>`;
const hand = (cw, spread, step) => `<div class="hand" style="--cw:${cw}px">${handCards.map(([t, n, p], i) => {
  const k = i - 3;
  return `<div class="card ${i === 2 ? 'sel' : ''}" style="transform:translateX(${k * step}px) rotate(${k * spread}deg) translateY(${i === 2 ? -18 : 0}px)">${t}<img src="${ill}/${n}.webp"><p>${p}</p></div>`;
}).join('')}</div>`;

function game(phone, open) {
  if (phone) {
    return `<div class="board" style="left:15px;top:10px;width:360px;height:625px">${map(330, -140, -60)}</div>
      ${hand(92, 1.5, 40).replace('class="hand" style="', 'class="hand" style="--hb:78px;')}
      <div class="panel" style="left:40px;right:40px;top:30px;padding:4px 10px;text-align:center;font-size:16px">${orn()}Choose a wizard to target</div>
      <div style="position:absolute;left:4px;top:120px;display:flex;flex-direction:column;gap:6px">${wiz.map(([n, hp]) => `<div class="por" style="transform:scale(.8)"><img src="${ill}/${n}.webp"><b>${hp}</b></div>`).join('')}</div>
      <div class="tab" style="left:0;top:380px;height:130px;width:42px"><span>Wizards</span></div>
      <div class="tab r" style="right:0;top:140px;height:140px;width:42px"><span>Chronicle</span></div>
      <div class="tab r" style="right:0;top:330px;height:120px;width:42px"><span>Camera</span></div>
      <div class="btn hover" style="position:absolute;left:50%;margin-left:-90px;width:180px;bottom:14px;height:46px;font-size:18px">End turn</div>`;
  }
  return `<div class="board" style="left:80px;top:14px;width:1280px;height:690px">${map(640, -16, -300)}</div>
    ${hand(150, 4, 112)}
    <div class="panel" style="left:470px;width:500px;top:30px;text-align:center;font-size:20px">${orn()}Choose a wizard to target</div>
    <div style="position:absolute;left:10px;top:110px;display:flex;flex-direction:column;gap:12px">${wiz.map(([n, hp]) => `<div class="por"><img src="${ill}/${n}.webp"><b>${hp}</b></div>`).join('')}</div>
    <div class="tab" style="left:0;top:420px"><span>Wizards</span></div>
    <div class="tab" style="left:0;top:640px;height:140px"><span>Camera</span></div>
    ${open ? `<div class="panel" style="right:56px;top:120px;width:340px;height:420px"><div style="text-align:center;font-size:22px;color:#1f5a3a">Chronicle</div>
      <div class="log">${['Owyn cast <b>Fireball</b> at Mira', 'Mira took 4 damage', 'Tobble moved 2 squares', 'Zed drew a card', 'Owyn opened a door', '<b>Your turn</b> · 3 actions left'].map((t) => `<div>${t}</div>`).join('')}</div>${orn()}</div>` : ''}
    <div class="tab r" style="right:0;top:200px"><span>Chronicle</span></div>
    <div style="position:absolute;right:60px;bottom:250px;display:flex;flex-direction:column;gap:22px;align-items:flex-end">
      <div class="btn hover" style="width:220px">End turn</div><div class="btn off" style="width:180px;height:46px;font-size:18px">Undo</div></div>`;
}

function menu() {
  return `<img src="${K}/scene.webp" style="position:absolute;right:20px;top:40px;width:900px;height:800px;object-fit:cover;
    -webkit-mask-image:radial-gradient(ellipse 50% 50% at 50% 50%,#000 60%,transparent 100%)">
  <div class="panel" style="left:70px;top:60px;width:440px;height:780px;padding:18px 20px">${orn()}
    <div style="text-align:center;font-size:58px;color:#1f5a3a;text-shadow:0 2px 0 #fff8">WIZ-WAR</div>
    <div style="text-align:center;font-weight:normal;font-size:20px;margin:2px 0 40px">Welcome back, <b>Owyn</b></div>
    <div style="display:flex;flex-direction:column;align-items:center;gap:34px">
      <div class="btn hover" style="width:300px;height:64px;font-size:26px">Play</div><div class="btn" style="width:300px;height:64px;font-size:26px">Join a game</div>
      <div class="btn" style="width:300px;height:64px;font-size:26px">My wizard</div><div class="btn pressed" style="width:300px;height:64px;font-size:26px">Settings</div>
      <div class="btn off" style="width:300px;height:64px;font-size:22px">Resume (no game)</div></div></div>`;
}

function kit() {
  const sizes = [[220, 140], [360, 240], [560, 360]];
  return `<div style="position:absolute;inset:0;background:url(${K}/bg-menu.webp) center/cover"></div>
  <div style="position:absolute;left:40px;top:20px;font-size:28px;color:#1f5a3a">Kit at three sizes (same pieces, 9-slice / border-image)</div>
  ${sizes.map(([w, h], i) => `<div class="panel" style="left:${60 + [0, 270, 670][i]}px;top:110px;width:${w}px;height:${h}px;font-size:16px">${orn(i > 0)}Panel ${w}×${h}</div>`).join('')}
  ${[[140, 44, 16], [240, 54, 22], [420, 72, 30]].map(([w, h, f], i) => `<div class="btn" style="position:absolute;left:${80 + [0, 220, 520][i]}px;top:560px;width:${w}px;height:${h}px;font-size:${f}px">Play</div>`).join('')}
  ${['', 'hover', 'pressed', 'off'].map((s, i) => `<div class="btn ${s}" style="position:absolute;left:${80 + i * 300}px;top:680px;width:240px">${s || 'normal'}</div>`).join('')}
  ${[[110, 40], [170, 50], [260, 60]].map(([h, w], i) => `<div class="tab" style="left:${1260 + i * 50}px;top:${520 - h / 2 + 120}px;height:${h}px;width:${w}px"><span>Tab</span></div>`).join('')}
  ${[40, 56, 84].map((s, i) => `<div class="por" style="position:absolute;left:${1260 + i * 60}px;top:300px;transform:scale(${s / 56});transform-origin:0 0"><img src="${ill}/fire-cloak.webp"></div>`).join('')}`;
}

async function coverage(pg) {
  return pg.evaluate(() => {
    let hit = 0, n = 0;
    const W = innerWidth, H = innerHeight, step = 4;
    const rects = [...document.querySelectorAll('.board, .card')];
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
      n++;
      if (document.elementsFromPoint(x, y).some((e) => rects.includes(e) || rects.some((r) => r.contains(e)))) hit++;
    }
    return Math.round((hit / n) * 1000) / 10;
  });
}

const pages = [
  ['menu', menu(), 1440, 900], ['game', game(false, false), 1440, 900], ['game-chronicle', game(false, true), 1440, 900],
  ['phone', game(true, false), 390, 844], ['kit', kit(), 1440, 900],
];
const browser = await chromium.launch();
const report = {};
for (const [name, body, w, h] of pages) {
  const pg = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: w < 500 ? 2 : 1 });
  const f = join(out, `${name}.html`);
  writeFileSync(f, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style><body${name === 'menu' ? ` style="background-image:url(${K}/bg-menu.webp)"` : ''}>${body}</body>`);
  await pg.goto(`file://${f}`);
  await pg.waitForLoadState('networkidle');
  await pg.screenshot({ path: join(out, `${name}.png`) });
  if (name.startsWith('game') || name === 'phone') report[name] = `${await coverage(pg)}% of ${w}×${h}`;
  await pg.close();
}
await browser.close();
writeFileSync(join(out, 'coverage.json'), JSON.stringify(report, null, 1));
console.log(report);

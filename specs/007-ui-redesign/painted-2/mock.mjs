// Assembles the painted-2 mock-ups from the WebP kit (kit/<variant>/) and screenshots them with Playwright.
//   node specs/007-ui-redesign/painted-2/mock.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'mockups');
mkdirSync(out, { recursive: true });
const ill = '../../../../assets/cards/illustrations';
const board = '../../painted/src/board.webp';

const V = {
  emerald: { ink: '#1f5a3a', side: 'left', wiz: ['Owyn', 'Mira', 'Tobble', 'Zed'] },
  sapphire: { ink: '#24407e', side: 'right' },
  ruby: { ink: '#7a1426', side: 'left' },
};

const css = (v) => `
* { box-sizing: border-box; margin: 0; }
body { width: 1920px; height: 1080px; overflow: hidden; font-family: Georgia, serif; font-weight: bold; position: relative;
  background: url(../kit/${v}/bg.webp) center/cover; color: #4a2e14; }
.panel { position: absolute; border: 46px solid transparent; border-image: url(../kit/${v}/frame.webp) 9% fill / 46px stretch;
  filter: drop-shadow(0 14px 18px #3a24104d); }
.panel > .in { position: absolute; inset: -18px; }
.panel::before, .panel::after { content: ''; position: absolute; width: 130px; height: 130px; top: -58px;
  background: url(../kit/${v}/corner.webp) 0 0/contain no-repeat; pointer-events: none; }
.panel::before { left: -58px; } .panel::after { right: -58px; transform: scaleX(-1); }
.clasp { position: absolute; top: -70px; left: 50%; width: 220px; height: 80px; transform: translateX(-50%);
  background: url(../kit/${v}/clasp.webp) center/contain no-repeat; }
.title { text-align: center; font-size: 30px; color: ${V[v].ink}; margin-bottom: 12px; }
.btn { display: grid; place-items: center; width: 400px; height: 104px; color: #fffbe8; font-size: 34px;
  background: url(../kit/${v}/btn-normal.webp) center/100% 100% no-repeat; text-shadow: 0 2px 0 #0009, 0 0 10px #000a; }
.btn.hover { background-image: url(../kit/${v}/btn-hover.webp); }
.btn.pressed { background-image: url(../kit/${v}/btn-pressed.webp); }
.btn.off { background-image: url(../kit/${v}/btn-disabled.webp); color: #ece6da; }
.tab { position: absolute; width: 62px; height: 200px; background: url(../kit/${v}/tab.webp) center/100% 100% no-repeat;
  filter: drop-shadow(0 8px 10px #3a24104d); }
.tab span { position: absolute; left: 50%; top: 52%; transform: translate(-50%, -50%) rotate(-90deg); font-size: 19px;
  color: ${V[v].ink}; white-space: nowrap; }
.tab.r span { transform: translate(-50%, -50%) rotate(90deg); }
.tab.r { transform: scaleX(-1); } .tab.r span { transform: translate(-50%, -50%) rotate(90deg) scaleY(-1); }
.card { width: 200px; height: 290px; border-radius: 12px; background: #f6ecd2; padding: 8px; font-size: 18px;
  text-align: center; flex: none; box-shadow: 0 0 0 3px #c89a42, 0 10px 20px #0006; }
.card img { width: 100%; height: 100px; object-fit: cover; border-radius: 6px; margin: 6px 0; }
.card p { font-weight: normal; font-size: 15px; text-align: start; line-height: 1.25; }
.row { display: flex; gap: 12px; align-items: center; margin-bottom: 14px; font-size: 22px; }
.por { width: 58px; height: 58px; border-radius: 50%; object-fit: cover; box-shadow: 0 0 0 3px #c89a42, 0 0 0 5px #7a5420; }
.bar { height: 12px; border-radius: 6px; background: #5a2a20; margin-top: 6px; }
.bar i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(#ff7a6a, #b81c28); }
.stats { font-weight: normal; font-size: 15px; opacity: .85; }
.log div { font-weight: normal; font-size: 20px; padding: 7px 0; border-bottom: 1.5px solid #c89a4299; }
.cam { display: flex; gap: 10px; } .cam b { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center;
  background: #f8efd8; box-shadow: 0 0 0 3px #c89a42; font-size: 24px; }
`;

const wizards = [['Owyn', 'fire-cloak', 15, '3 cards · 2 spells'], ['Mira', 'waterbolt', 11, '5 cards · 1 treasure'],
  ['Tobble', 'gnome-form', 7, '2 cards · gnome form'], ['Zed', 'lightning-bolt', 13, '4 cards']];
const hand = [['Fireball', 'fireball', 'Deal 4 damage to a wizard in sight.'], ['Lightning', 'lightning-bolt', 'Deal 3 damage; it bounces once.'],
  ['Shield', 'shield', 'Block one attack this turn.'], ['Teleport', 'teleport', 'Move to any empty square.'],
  ['Stone Dead', 'stone-dead', 'Turn a creature to stone.'], ['Zot', 'zot', 'A small zap: 1 damage.']];

const P = (style, inner, title) => `<div class="panel" style="${style}"><div class="clasp"></div><div class="in">${title ? `<div class="title">${title}</div>` : ''}${inner}</div></div>`;
const wizPanel = (style) => P(style, wizards.map(([n, img, hp, s]) => `<div class="row"><img class="por" src="${ill}/${img}.webp">
  <div style="flex:1">${n} <span style="float:right;color:#b81c28">♥ ${hp}</span><div class="bar"><i style="width:${hp * 6}%"></i></div>
  <div class="stats">${s}</div></div></div>`).join(''), 'Wizards');
const logPanel = (style) => P(style, `<div class="log">${['Owyn cast <b>Fireball</b> at Mira', 'Mira took 4 damage', 'Tobble moved 2 squares',
  'Zed drew a card', 'Owyn opened a door', '<b>Your turn</b> · 3 actions left'].map((t) => `<div>${t}</div>`).join('')}</div>`, 'Chronicle');
const camPanel = (style) => P(style, `<div class="cam"><b>−</b><b>⟲</b><b>◎</b><b>⟳</b><b>+</b></div>`);
const promptPanel = (style) => P(style, `<div style="text-align:center;font-size:26px;padding-top:2px">Choose a wizard to target</div>`);
const actPanel = (style) => P(style, `<div style="display:flex;flex-direction:column;align-items:center;gap:6px">
  <div class="btn hover" style="width:300px;height:84px;font-size:30px">End turn</div><div class="btn off" style="width:300px;height:84px;font-size:28px">Undo</div></div>`);
const tab = (style, label, right) => `<div class="tab ${right ? 'r' : ''}" style="${style}"><span>${label}</span></div>`;

function game(v) {
  const base = `
  <div style="position:absolute;left:580px;top:24px;width:760px;height:760px;border-radius:8px;background:url(${board}) center/cover;
    box-shadow:0 0 0 4px #c89a42,0 0 0 6px #7a5420,0 20px 40px #3a241066"></div>
  <div style="position:absolute;left:0;right:0;bottom:-40px;display:flex;justify-content:center;gap:16px;align-items:flex-end">
    ${hand.map(([t, n, p], i) => `<div class="card" style="${i === 2 ? 'transform:translateY(-36px);box-shadow:0 0 0 4px #ffd56a,0 0 26px #ffcf5a' : ''}">${t}<img src="${ill}/${n}.webp"><p>${p}</p></div>`).join('')}
  </div>`;
  const layouts = {
    emerald: `${wizPanel('left:40px;top:120px;width:420px;height:470px')}${camPanel('left:40px;top:660px;width:380px;height:130px')}
      ${tab('right:0;top:220px', 'Chronicle ‹', true)}${promptPanel('left:690px;top:30px;width:540px;height:110px')}
      ${actPanel('right:30px;bottom:40px;width:380px;height:250px')}`,
    sapphire: `${logPanel('right:40px;top:110px;width:440px;height:470px')}${actPanel('right:30px;bottom:40px;width:380px;height:250px')}
      ${promptPanel('left:690px;top:30px;width:540px;height:110px')}
      ${wizards.map(([n, img], i) => `<img class="por" src="${ill}/${img}.webp" style="position:absolute;left:18px;top:${150 + i * 84}px;width:66px;height:66px;filter:drop-shadow(0 6px 8px #0005)">`).join('')}
      ${tab('left:0;top:520px', 'Wizards ›')}${tab('left:0;top:740px', 'Camera ›')}`,
    ruby: `${wizPanel('right:40px;top:40px;width:420px;height:470px')}${logPanel('right:40px;top:550px;width:440px;height:380px')}
      ${tab('left:0;top:120px', 'Camera ›')}${promptPanel('left:690px;top:30px;width:540px;height:110px')}
      ${actPanel('left:30px;bottom:40px;width:380px;height:250px')}`,
  };
  return base + layouts[v];
}

function menu(v) {
  const left = V[v].side === 'left';
  const px = left ? 80 : 1920 - 80 - 620;
  return `
  <img src="../kit/${v}/scene.webp" style="position:absolute;${left ? 'right:40px' : 'left:40px'};top:60px;width:1180px;height:900px;object-fit:cover;
    -webkit-mask-image:radial-gradient(ellipse 50% 50% at 50% 50%,#000 60%,transparent 100%)">
  ${P(`left:${px}px;top:70px;width:620px;height:940px`, `
    <div style="text-align:center;font-size:96px;color:${V[v].ink};letter-spacing:2px;text-shadow:0 3px 0 #fff8,0 0 1px #000">WIZ-WAR</div>
    <div style="text-align:center;font-weight:normal;font-size:26px;margin:4px 0 26px">Welcome back, <b>Owyn</b></div>
    <div style="display:flex;flex-direction:column;align-items:center;gap:16px">
      <div class="btn hover">Play</div><div class="btn">Join a game</div><div class="btn">My wizard</div>
      <div class="btn pressed">Settings</div><div class="btn off">Resume (no game)</div></div>`)}`;
}

const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
for (const v of Object.keys(V)) {
  for (const [kind, body] of [['menu', menu(v)], ['game', game(v)]]) {
    const f = join(out, `${v}-${kind}.html`);
    writeFileSync(f, `<!doctype html><meta charset="utf-8"><style>${css(v)}</style><body>${body}</body>`);
    await pg.goto(`file://${f}`);
    await pg.waitForLoadState('networkidle');
    await pg.screenshot({ path: join(out, `${v}-${kind}.png`) });
    console.log('shot', v, kind);
  }
}
await browser.close();

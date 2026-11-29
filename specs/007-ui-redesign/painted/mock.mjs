// Builds the painted-kit mock-ups (HTML using the painted layers in kit/) and screenshots them with Playwright.
//   node specs/007-ui-redesign/painted/mock.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'mockups');
const ill = '../../../../assets/cards/illustrations';
const K = '../kit';

const css = `
@font-face { font-family: G; src: local('Georgia Bold'), local('Georgia-Bold'); }
* { box-sizing: border-box; margin: 0; }
body { width: 1920px; height: 1080px; overflow: hidden; font-family: Georgia, serif; font-weight: bold; position: relative;
  background: #000 center/cover; }
.panel { position: absolute; border: 96px solid transparent; border-image: url(${K}/panel-dark.webp) 110 fill / 96px stretch;
  color: #fbeed0; padding: 0; }
.panel.parch { border-image-source: url(${K}/panel-parchment.webp); color: #3c2410; }
.panel .in { position: absolute; inset: -40px; }
.banner { position: absolute; background: url(${K}/banner.webp) center/100% 100% no-repeat; color: #ffe7a6;
  display: grid; place-items: center; text-shadow: 0 3px 0 #4a0d18, 0 0 12px #000a; letter-spacing: 1px; }
.btn { display: grid; place-items: center; width: 420px; height: 104px; color: #fff8e4; font-size: 38px;
  background: url(${K}/button-primary-normal.webp) center/100% 100% no-repeat; text-shadow: 0 3px 0 #0008; }
.btn.blue { background-image: url(${K}/button-secondary-normal.webp); }
.btn.hover { background-image: url(${K}/button-primary-hover.webp); }
.btn.blue.hover { background-image: url(${K}/button-secondary-hover.webp); }
.btn.pressed { background-image: url(${K}/button-primary-pressed.webp); padding-top: 8px; }
.btn.off { background-image: url(${K}/button-primary-disabled.webp); color: #d6d0c6; }
.divider { height: 40px; background: url(${K}/divider.webp) center/contain no-repeat; }
.corner { position: absolute; width: 150px; height: 150px; background: url(${K}/corner.webp) 0 0/contain no-repeat; }
.plaque { display: grid; place-items: center; background: url(${K}/plaque.webp) center/100% 100% no-repeat;
  color: #ffe7a6; }
.medal { position: relative; width: 112px; height: 112px; flex: none; }
.medal img { position: absolute; z-index: 1; inset: 24px; width: 64px; height: 64px; border-radius: 50%; object-fit: cover; }
.medal::after { content: ''; position: absolute; inset: 0; background: url(${K}/medallion.webp) center/contain no-repeat; }
.card { width: 168px; height: 252px; border-radius: 12px; background: url(${K}/parchment.webp) center/200px;
  box-shadow: 0 0 0 4px #b8862e, 0 0 0 7px #5a3a12, 0 8px 18px #000a; padding: 8px; color: #3c2410; font-size: 15px;
  text-align: center; flex: none; }
.card img { width: 100%; height: 82px; object-fit: cover; border-radius: 4px; margin: 6px 0; box-shadow: 0 0 0 2px #7a5420; }
.card p { font-weight: normal; font-size: 13px; text-align: start; line-height: 1.25; }
`;

const wizards = [['Owyn', 'fire-cloak', 80], ['Mira', 'waterbolt', 55], ['Tobble', 'gnome-form', 35], ['Zed', 'lightning-bolt', 90]];
const hand = [['Fireball', 'fireball', 'Deal 4 damage to a wizard in sight.'], ['Lightning', 'lightning-bolt', 'Deal 3 damage; it bounces once.'],
  ['Shield', 'shield', 'Block one attack this turn.'], ['Teleport', 'teleport', 'Move to any empty square.'], ['Stone Dead', 'stone-dead', 'Turn a creature to stone.']];

const page = (bg, body) => `<!doctype html><meta charset="utf-8"><style>${css}</style>
<body style="background-image:url(${K}/${bg}.webp)">${body}</body>`;

const menu = (variant) => page('bg-menu', `
${variant === 'grimoire' ? `
  <div class="banner" style="left:610px;top:40px;width:700px;height:200px;font-size:84px">WIZ-WAR</div>
  <div class="panel parch" style="left:640px;top:220px;width:640px;height:800px">
    <div class="in" style="display:flex;flex-direction:column;align-items:center;gap:22px;padding-top:40px">
      <div class="btn hover">Play</div><div class="btn blue">Join a game</div><div class="btn blue">My wizard</div>
      <div class="divider" style="width:420px"></div><div class="btn pressed">Settings</div><div class="btn off">Resume (no game)</div>
    </div></div>
  ${[['220px', 'fire-cloak'], ['1440px', 'gnome-form']].map(([l, n]) => `
  <div class="panel" style="left:${l};top:300px;width:280px;height:420px"><div class="in"><img src="${ill}/${n}.webp"
    style="width:100%;height:100%;object-fit:cover;border-radius:12px"></div></div>`).join('')}` : `
  <div class="corner" style="left:20px;top:20px"></div><div class="corner" style="right:20px;top:20px;transform:scaleX(-1)"></div>
  <div class="corner" style="left:20px;bottom:20px;transform:scaleY(-1)"></div><div class="corner" style="right:20px;bottom:20px;transform:scale(-1)"></div>
  <div class="banner" style="left:110px;top:70px;width:640px;height:180px;font-size:76px">WIZ-WAR</div>
  <div class="panel" style="left:130px;top:250px;width:600px;height:760px">
    <div class="in" style="display:flex;flex-direction:column;align-items:center;gap:18px;padding-top:20px">
      <div class="plaque" style="width:440px;height:110px;font-size:28px">Welcome back, Owyn</div>
      <div class="btn">Play</div><div class="btn blue hover">Join a game</div><div class="btn blue">My wizard</div>
      <div class="divider" style="width:400px"></div><div class="btn off">Settings</div></div></div>
  <img src="${ill}/lightning-bolt.webp" style="position:absolute;left:820px;top:160px;width:1000px;height:760px;object-fit:cover;border-radius:24px;box-shadow:0 0 0 8px #c99a3a,0 0 0 14px #5a3a12,0 20px 40px #000c">`}
`);

const game = (variant) => {
  const left = variant === 'night' ? '' : 'parch';
  const right = variant === 'night' ? 'parch' : '';
  return page(variant === 'night' ? 'bg-menu' : 'bg-game', `
  <div class="panel ${left}" style="left:20px;top:60px;width:500px;height:700px"><div class="in" style="padding:50px 20px 0">
    ${wizards.map(([n, img, hp]) => `<div style="display:flex;gap:14px;align-items:center;margin-bottom:22px">
      <div class="medal"><img src="${ill}/${img}.webp"></div><div style="flex:1;font-size:30px">${n}
      <div style="height:18px;border-radius:9px;background:#3a1010;box-shadow:0 0 0 3px #b8862e;margin-top:8px">
      <div style="width:${hp}%;height:100%;border-radius:9px;background:linear-gradient(#ff6a6a,#b01a28)"></div></div></div></div>`).join('')}
  </div></div>
  <div class="banner" style="left:90px;top:22px;width:360px;height:110px;font-size:36px">Wizards</div>
  <div style="position:absolute;left:600px;top:40px;width:720px;height:720px;border-radius:10px;background:url(../src/board.webp) center/cover;
    box-shadow:0 0 0 10px #c99a3a,0 0 0 16px #5a3a12,0 20px 50px #000c"></div>
  <div class="corner" style="left:570px;top:10px;width:120px;height:120px"></div><div class="corner" style="left:1230px;top:10px;width:120px;height:120px;transform:scaleX(-1)"></div>
  <div class="panel ${right}" style="left:1400px;top:60px;width:500px;height:700px"><div class="in" style="padding:56px 30px 0;font-size:25px;line-height:1.3">
    ${['Owyn cast <b>Fireball</b> at Mira', 'Mira took 4 damage', 'Tobble moved 2 squares', 'Zed drew a card', 'Owyn opened a door', 'Your turn: 3 actions left']
      .map((t, i) => `<div style="font-weight:normal">${t}</div>${i < 5 ? '<div class="divider" style="height:26px;margin:6px 0"></div>' : ''}`).join('')}
  </div></div>
  <div class="banner" style="left:1470px;top:22px;width:360px;height:110px;font-size:36px">Chronicle</div>
  <div style="position:absolute;left:0;right:0;bottom:0;height:300px;background:linear-gradient(#0000,#000a 40%)"></div>
  <div class="divider" style="position:absolute;left:300px;right:300px;bottom:290px;height:40px"></div>
  <div style="position:absolute;left:470px;bottom:20px;display:flex;gap:22px;align-items:flex-end">
    ${hand.map(([t, n, p], i) => `<div class="card" style="${i === 2 ? 'transform:translateY(-30px);box-shadow:0 0 0 4px #ffd36a,0 0 0 7px #5a3a12,0 0 30px #ffcf5a' : ''}">${t}<img src="${ill}/${n}.webp"><p>${p}</p></div>`).join('')}
  </div>
  <div style="position:absolute;left:40px;bottom:60px;display:flex;gap:10px">
    ${[2, 3, 4].map((n) => `<div class="medal" style="width:110px;height:110px"><div style="position:absolute;z-index:1;inset:28px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#9fd4ff,#1d5bb8 60%,#0c2a60);display:grid;place-items:center;color:#fff;font-size:40px;text-shadow:0 2px 0 #0008">${n}</div></div>`).join('')}
  </div>
  <div style="position:absolute;right:40px;bottom:40px;display:flex;flex-direction:column;gap:10px">
    <div class="btn hover">End turn</div><div class="btn off">Undo</div></div>
  `);
};

const pages = { 'menu-grimoire': menu('grimoire'), 'menu-tower': menu('tower'), 'game-night': game('night'), 'game-forest': game('forest') };
const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
for (const [name, html] of Object.entries(pages)) {
  const f = join(out, `${name}.html`);
  writeFileSync(f, html);
  await pg.goto(`file://${f}`);
  await pg.waitForLoadState('networkidle');
  await pg.screenshot({ path: join(out, `${name}.png`) });
  console.log('shot', name);
}
await browser.close();

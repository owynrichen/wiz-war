import fs from 'fs';
const A='../../../../assets';
const V={
 'gilded-stage':{name:'Gilded Stage',desc:'Grimoire frames (dark painted panels, gold filigree borders, illuminated capitals) with big bold stage buttons.',
  t:`--bg:#1a1420;--bg2:#2b1e33;--panel:#241a2c;--panel-ink:#f3e6c4;--gold:#d9b25a;--gold-hi:#ffe39a;--accent:#c0392b;--btn:#e8a23a;--btn-ink:#2a1606;--btn-edge:#7a3f0c;--parch:#efe0b8;--parch-ink:#2c2015;--radius:10px;--btn-radius:999px;--frame:3px double var(--gold);--btn-border:4px solid var(--btn-edge);--shadow:0 0 0 2px #0008,0 10px 30px #000a;--font-display:'Cinzel Decorative','Cinzel',Georgia,serif;--font-body:Georgia,'Times New Roman',serif;--btn-shadow:0 6px 0 var(--btn-edge);--bg-art:radial-gradient(ellipse at 50% 20%,#4a2d55 0%,#1a1420 70%);--tilt:0deg;`},
 'bright-codex':{name:'Bright Codex',desc:'Stage-bright, saturated palette and brush borders, with gold illuminated capitals, corner pieces and leaf details.',
  t:`--bg:#5fb6d9;--bg2:#ffd66b;--panel:#fff4d6;--panel-ink:#2a1a0e;--gold:#c8951e;--gold-hi:#ffd85a;--accent:#e2463a;--btn:#e2463a;--btn-ink:#fff8e8;--btn-edge:#7c1d14;--parch:#fff4d6;--parch-ink:#2a1a0e;--radius:22px;--btn-radius:18px;--frame:5px solid #2a1a0e;--btn-border:4px solid #2a1a0e;--shadow:6px 6px 0 #2a1a0e;--font-display:'Cinzel',Georgia,serif;--font-body:'Trebuchet MS',Verdana,sans-serif;--btn-shadow:0 6px 0 #2a1a0e;--bg-art:linear-gradient(160deg,#7cc6e6 0%,#5fb6d9 40%,#ffd66b 100%);--tilt:-1.2deg;`},
 'storybook-gilt':{name:'Storybook Gilt',desc:'Balanced: mid-dark jewel panels with painted brush edges and gold trim, chunky friendly buttons, parchment reading surfaces.',
  t:`--bg:#24324a;--bg2:#3d2c4f;--panel:#33405e;--panel-ink:#fbf0d4;--gold:#e0b24f;--gold-hi:#ffe08a;--accent:#2f7fa8;--btn:#3f8f3f;--btn-ink:#fffbe9;--btn-edge:#1d4a1d;--parch:#f2e3bd;--parch-ink:#2c2015;--radius:16px;--btn-radius:14px;--frame:4px solid var(--gold);--btn-border:3px solid var(--gold);--shadow:0 0 0 3px #1a1426,0 8px 0 #1a1426aa;--font-display:'Cinzel',Georgia,serif;--font-body:Georgia,serif;--btn-shadow:0 5px 0 var(--btn-edge);--bg-art:radial-gradient(circle at 30% 10%,#46608a,#24324a 60%,#1a2236);--tilt:-.6deg;`}};
const common=`
:root{--school-white:#c9b98f;--school-alchemy:#c7792a;--school-conjuring:#2f7fa8;--school-elemental:#c0392b;--school-mentalism:#7d3fa0;--school-mutation:#3f8f3f;--school-thaum:#b38b1d;--space-1:4px;--space-2:8px;--space-3:12px;--space-4:16px;--space-6:24px;--fs-s:13px;--fs-m:15px;--fs-l:20px;--fs-xl:34px;--fs-hero:64px;--dur-press:120ms;--ease-bounce:cubic-bezier(.3,1.6,.5,1);}
*{box-sizing:border-box}body{margin:0;background:var(--bg-art);color:var(--panel-ink);font-family:var(--font-body);font-size:var(--fs-m);min-height:100vh;overflow:hidden}
h1,h2,h3{font-family:var(--font-display);margin:0}
.panel{background:var(--panel);border:var(--frame);border-radius:var(--radius);box-shadow:var(--shadow);padding:var(--space-3);position:relative}
.panel::before,.panel::after{content:'';position:absolute;width:18px;height:18px;border:2px solid var(--gold-hi);transform:rotate(45deg);background:var(--gold);top:-11px;inset-inline-start:-11px}
.panel::after{inset-inline-start:auto;inset-inline-end:-11px}
.panel h3{font-size:var(--fs-l);color:var(--gold);border-bottom:1px solid var(--gold);margin-bottom:var(--space-2);padding-bottom:var(--space-1)}
.parch{background:var(--parch);color:var(--parch-ink);border-radius:calc(var(--radius) / 2);box-shadow:inset 0 0 18px #8a6a3a66}
.btn{font-family:var(--font-display);font-weight:700;font-size:var(--fs-l);background:var(--btn);color:var(--btn-ink);border:var(--btn-border);border-radius:var(--btn-radius);box-shadow:var(--btn-shadow);padding:var(--space-3) var(--space-6);min-height:48px;cursor:pointer;transition:transform var(--dur-press) var(--ease-bounce)}
.btn.alt{background:var(--panel);color:var(--panel-ink)}
.btn.sm{font-size:var(--fs-m);padding:var(--space-2) var(--space-4)}
.cap::first-letter{font-size:2.2em;color:var(--gold-hi);text-shadow:0 0 6px var(--gold),1px 1px 0 #000;float:inline-start;line-height:.9;margin-inline-end:4px;font-family:var(--font-display)}
/* menu */
.menu{display:grid;grid-template-columns:1fr 520px 1fr;align-items:center;height:100vh;gap:var(--space-6);padding:var(--space-6)}
.menu .fan{position:relative;height:520px}.menu .fan img{position:absolute;width:230px;border-radius:12px;box-shadow:var(--shadow)}
.title{text-align:center;font-size:var(--fs-hero);color:var(--gold-hi);text-shadow:0 3px 0 var(--btn-edge),0 0 20px var(--gold);transform:rotate(var(--tilt))}
.sub{text-align:center;color:var(--panel-ink);margin-bottom:var(--space-6);font-style:italic}
.menu .stack{display:flex;flex-direction:column;gap:var(--space-4)}
.menu .stack .btn{font-size:24px;padding:var(--space-4)}
.profile{display:flex;gap:var(--space-3);align-items:center;margin-top:var(--space-4)}
.av{width:48px;height:48px;border-radius:50%;border:3px solid var(--gold);background:radial-gradient(circle at 40% 35%,#fff8,transparent 50%),var(--c,#7d3fa0);display:inline-block;flex:none}
/* game */
.game{display:grid;grid-template-columns:260px 1fr 300px;grid-template-rows:56px 1fr 210px;gap:var(--space-3);height:100vh;padding:var(--space-3)}
.top{grid-column:1/4;display:flex;align-items:center;gap:var(--space-4)}.top h2{color:var(--gold-hi);font-size:26px}
.turn{margin-inline-start:auto;padding:var(--space-2) var(--space-4);border-radius:999px;background:var(--accent);color:#fff;font-family:var(--font-display);border:var(--btn-border)}
.board{position:relative;overflow:hidden;padding:0;display:flex;align-items:center;justify-content:center;background:#111}
.board .bimg{height:100%;max-width:100%;object-fit:contain}
.wiz{position:absolute;width:40px;height:40px;border-radius:50%;border:3px solid #fff;box-shadow:0 3px 6px #000c;background:radial-gradient(circle at 40% 35%,#fff9,transparent 45%),var(--c)}
.tok{position:absolute;width:38px}
.players .pl{display:flex;gap:var(--space-2);align-items:center;margin-bottom:var(--space-3)}
.bar{height:12px;border-radius:6px;background:#0005;overflow:hidden;flex:1;border:1px solid var(--gold)}.bar i{display:block;height:100%;background:linear-gradient(90deg,#e2463a,#ff8a5a)}
.stat{font-size:var(--fs-s)}
.log{font-size:var(--fs-s);padding:var(--space-2);height:calc(100% - 40px);overflow:hidden;line-height:1.5}
.log p{margin:0 0 6px}
.hand{grid-column:1/3;display:flex;align-items:flex-end;gap:var(--space-2);padding:var(--space-2) var(--space-4)}
.hand img{width:128px;border-radius:8px;box-shadow:0 6px 14px #000a;transition:transform .2s}.hand img.lift{transform:translateY(-22px) rotate(-2deg);outline:3px solid var(--gold-hi)}
.hand .lbl{writing-mode:vertical-rl;transform:rotate(180deg);font-family:var(--font-display);color:var(--gold)}
.actions{display:flex;flex-direction:column;gap:var(--space-2)}
.play{display:flex;gap:var(--space-2)}.play img{width:62px;border-radius:5px}
.prompt{position:absolute;top:var(--space-3);inset-inline-start:50%;transform:translateX(-50%);padding:var(--space-2) var(--space-4);font-weight:700}
/* phone */
@media (max-width:500px){.game{grid-template-columns:1fr;grid-template-rows:44px 1fr auto auto auto;padding:var(--space-2);gap:var(--space-2)}
.top{grid-column:1}.top h2{font-size:18px}.side,.logp{display:none}.mstats{display:flex!important}
.board{min-height:0}.hand{grid-column:1;overflow:hidden;padding:var(--space-1)}.hand img{width:74px}.hand .lbl{display:none}
.actions{flex-direction:row}.actions .btn{flex:1;font-size:var(--fs-s);padding:var(--space-2)}.rpanel{display:contents}.rpanel>.panel:not(.actions){display:none}}
.mstats{display:none;gap:var(--space-2);font-size:var(--fs-s);justify-content:space-between;padding:var(--space-2)!important}
`;
const extra={
 'gilded-stage':`.panel{background:linear-gradient(180deg,#2e2138,#1e1626)}.panel{outline:1px solid var(--gold-hi);outline-offset:-7px}.btn{text-transform:uppercase;letter-spacing:1px}`,
 'bright-codex':`.panel{border-radius:24px 14px 26px 12px/14px 26px 12px 24px}.btn{border-radius:20px 12px 22px 10px/12px 22px 10px 20px}.panel h3{color:var(--accent)}.panel::before,.panel::after{background:var(--gold-hi);border-color:var(--gold)}.title{color:#fff;text-shadow:0 4px 0 #2a1a0e,0 0 0 #000,4px 4px 0 var(--gold)}.sub{color:#2a1a0e}.top h2{color:#2a1a0e}.board{background:#2a1a0e}.cap::first-letter{color:var(--gold);text-shadow:2px 2px 0 #2a1a0e}`,
 'storybook-gilt':`.panel{border-radius:18px 12px 20px 10px/10px 20px 12px 18px}.btn.alt{border-color:var(--gold)}`};
const head=(k)=>`<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${V[k].name}</title><link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="ui.css"></head><body>`;
const menu=k=>head(k)+`<main class="menu"><div class="fan">
<img src="${A}/cards/Elemental/Fireball.png" style="left:40px;top:60px;transform:rotate(-14deg)">
<img src="${A}/cards/Conjuring/Fire Darts.png" style="left:150px;top:110px;transform:rotate(4deg)"></div>
<div><h1 class="title">Wiz-War</h1><p class="sub">Duel in the labyrinth</p>
<div class="panel stack"><button class="btn">Play now</button><button class="btn alt">Create a match</button><button class="btn alt">Join with code</button><button class="btn alt">Library</button><button class="btn alt sm">Settings</button>
<div class="profile"><span class="av" style="--c:var(--school-mentalism)"></span><div><b class="cap">Morgana the Grey</b><div class="stat">Guest · 12 wins</div></div></div></div></div>
<div class="fan"><img src="${A}/cards/Mentalism/${fs.readdirSync('../../../assets/cards/Mentalism')[0]}" style="left:20px;top:80px;transform:rotate(-5deg)"><img src="${A}/cards/Conjuring/Ka-Bong!.png" style="left:120px;top:150px;transform:rotate(12deg)"></div></main></body></html>`;
const hand=['Elemental/Fireball.png','Conjuring/Wall of Earth.png','Elemental/Lightning Bolt 2.png','Conjuring/Dispel.png','Conjuring/Energy 5.png','Conjuring/Glue.png'];
const game=k=>head(k)+`<main class="game"><header class="top"><h2>Wiz-War</h2><span class="stat">Round 7</span><span class="turn">Your turn · 2 moves left</span></header>
<aside class="panel players side"><h3 class="cap">Wizards</h3>
${[['Morgana','mentalism',13,'#7d3fa0'],['Brann','elemental',9,'#c0392b'],['Isolde','conjuring',15,'#2f7fa8'],['Fen','mutation',6,'#3f8f3f']].map(([n,s,l,c])=>`<div class="pl"><span class="av" style="--c:${c}"></span><div style="flex:1"><b>${n}</b><div class="bar"><i style="width:${l/15*100}%"></i></div><div class="stat">♥ ${l}/15 · ✋ 5 · ★ 0/2</div></div></div>`).join('')}
<h3 style="margin-top:12px">In play</h3><div class="play"><img src="${A}/cards/Conjuring/Shield.png"><img src="${A}/cards/Elemental/Fire Cloak.png"></div></aside>
<section class="panel board"><img class="bimg" src="${A}/boards/original/blue-A.webp">
<div class="parch prompt">Choose a target in line of sight</div>
<span class="wiz" style="--c:#7d3fa0;left:38%;top:42%"></span><span class="wiz" style="--c:#c0392b;left:62%;top:30%"></span><span class="wiz" style="--c:#2f7fa8;left:55%;top:70%"></span>
<img class="tok" src="${A}/tokens/wall-of-fire.webp" style="left:47%;top:55%"><img class="tok" src="${A}/tokens/stun.webp" style="left:66%;top:24%"><img class="tok" src="${A}/tokens/energy.webp" style="left:30%;top:65%"></section>
<div class="panel mstats"><span>♥ 13/15</span><span>✋ 5</span><span>★ 0/2</span><span>Brann ♥9</span></div>
<div class="rpanel"><section class="panel logp" style="height:100%"><h3 class="cap">Chronicle</h3><div class="parch log">
<p><b>Brann</b> cast Fireball at Isolde — 5 damage.</p><p><b>Isolde</b> countered with Shield.</p><p><b>Fen</b> moved 3 squares.</p><p><b>You</b> drew 2 cards.</p><p><b>You</b> picked up a treasure.</p><p><b>Brann</b> is stunned.</p></div></section></div>
<section class="hand"><span class="lbl">Your hand</span>${hand.map((h,i)=>`<img ${i==0?'class="lift"':''} src="${A}/cards/${h}">`).join('')}</section>
<section class="panel actions"><button class="btn">Cast Fireball</button><button class="btn alt sm">Move</button><button class="btn alt sm">End turn</button></section></main></body></html>`;
for(const k in V){fs.mkdirSync(k,{recursive:true});fs.writeFileSync(k+'/tokens.css',`/* ${V[k].name} design tokens (FR-001) */\n:root{${V[k].t}}\n`);fs.writeFileSync(k+'/ui.css',common+extra[k]);fs.writeFileSync(k+'/menu.html',menu(k));fs.writeFileSync(k+'/game.html',game(k));}
fs.writeFileSync('contact.html',`<!doctype html><html><body style="margin:0;background:#111;color:#eee;font:16px Georgia;display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:16px">${Object.keys(V).map(k=>`<div><h2 style="font-family:Cinzel,Georgia">${V[k].name}</h2><p style="font-size:13px">${V[k].desc}</p><img src="${k}-menu.png" style="width:100%"><img src="${k}-game.png" style="width:100%;margin-top:8px"><img src="${k}-phone.png" style="width:45%;margin-top:8px"></div>`).join('')}</body></html>`);
fs.writeFileSync('variants.json',JSON.stringify(Object.fromEntries(Object.entries(V).map(([k,v])=>[k,{name:v.name,desc:v.desc}])),null,1));

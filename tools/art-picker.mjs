#!/usr/bin/env node
// A small local page for choosing each card's illustration (wiz-war-830.7.4): every card's paintings side by side
// (both original-scene passes and the restaged v3/v4 passes from the share's review/comfy/), click one (or press
// 1-4) to pick it, mark cards for a repaint with a note. Picks save straight into data/art/card-illustrations.json
// (`pick`, `note`); "Import picks" runs tools/import-illustrations.mjs so the game shows them.
//
//   node tools/art-picker.mjs [--port 5197]     then open http://localhost:5197
import { execFile, execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const port = Number(argv[argv.indexOf('--port') + 1] || 5197) || 5197;
const dataFile = join(root, 'data/art/card-illustrations.json');
const share = JSON.parse(execFileSync('node', [join(root, 'tools/art-share.mjs'), 'paths'], { encoding: 'utf8' })).dev;
const comfy = join(share.review, 'comfy');
const thumbs = join(tmpdir(), 'wizwar-art-picker');
mkdirSync(thumbs, { recursive: true });
const slug = (k) =>
  k
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
const load = () => JSON.parse(readFileSync(dataFile, 'utf8'));

/** Every card with its paintings: main passes first (by seed), then v3, v4. */
function cards() {
  const files = readdirSync(comfy);
  const data = load();
  return Object.entries(data.illustrations).map(([key, c]) => {
    const s = slug(key);
    const mine = files.filter((f) => new RegExp(`^ill-${s}-([vr]\\d+-)?\\d+\\.png$`).test(f));
    const main = mine.filter((f) => /^\d+$/.test(f.slice(`ill-${s}-`.length, -4))).sort();
    const variants = mine.filter((f) => !main.includes(f)).sort();
    const options = [...main, ...variants].map((f) => {
      const pick = f.slice(`ill-${s}-`.length, -4);
      const v = /^v\d+/.test(pick) ? c.variants?.find((x) => pick.startsWith(`${x.id}-`)) : null;
      const r = /^r\d+/.test(pick) ? c.repaint : null;
      return { pick, file: f, about: r ? `${r.id} · repaint from your note` : v ? `${v.id} · ${v.camera.shot} · ${v.setting}` : `original · ${c.camera} · ${c.setting}` };
    });
    return { key, name: c.name ?? key, pick: c.pick != null ? String(c.pick) : null, imported: c.imported != null ? String(c.imported) : null, note: c.note ?? '', options };
  });
}

/** A cached 720px JPEG of a painting (the originals are 2048px PNGs), made without blocking the server. */
const making = new Map();
function thumb(file) {
  const out = join(thumbs, file.replace(/\.png$/, '.jpg'));
  if (existsSync(out)) return Promise.resolve(out);
  if (!making.has(file)) making.set(file, new Promise((ok, fail) => execFile('magick', [join(comfy, file), '-resize', '720x', '-quality', '82', out], (e) => (e ? fail(e) : ok(out)))));
  return making.get(file);
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Wiz-War: pick card illustrations</title>
<style>
body{margin:0;background:#141210;color:#e8dcc4;font:14px/1.4 system-ui,sans-serif}
header{position:sticky;top:0;z-index:2;background:#1f1b16;border-bottom:1px solid #3a3228;padding:10px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
header h1{font-size:17px;margin:0}
button,select{background:#2c261f;color:#e8dcc4;border:1px solid #5a4a36;border-radius:6px;padding:5px 10px;cursor:pointer}
button.primary{background:#b07a2a;color:#160f05;border-color:#b07a2a;font-weight:600}
main{padding:12px 16px}
.card{border:1px solid #3a3228;border-radius:8px;padding:10px;margin-bottom:14px;background:#1b1814}
.card.focus{border-color:#d9a441;box-shadow:0 0 0 2px #d9a44155}
.card h2{font-size:16px;margin:0 0 8px;display:flex;gap:10px;align-items:baseline}
.card h2 .state{font-size:12px;font-weight:normal;color:#9a8b72}
.card h2 .state.picked{color:#8fd18a}.card h2 .state.repaint{color:#e88a6a}
.opts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.opt{position:relative;border:3px solid transparent;border-radius:6px;cursor:pointer;background:#000}
.opt img{display:block;width:100%;aspect-ratio:1.88/1;object-fit:cover;border-radius:3px}
.opt .n{position:absolute;top:6px;left:6px;background:#000a;padding:1px 7px;border-radius:4px;font-weight:700}
.opt .about{font-size:11px;color:#b8a888;padding:3px 4px}
.opt:hover{border-color:#6a5a40}.opt.chosen{border-color:#5fc75a}
.opt .zoom{position:absolute;top:6px;right:6px;background:#000a;border:0;padding:2px 7px}
.note{margin-top:6px;display:flex;gap:8px;align-items:center}.note input{flex:1;background:#141210;color:#e8dcc4;border:1px solid #3a3228;border-radius:4px;padding:4px 6px}
#zoom{position:fixed;inset:0;background:#000d;display:none;align-items:center;justify-content:center;z-index:5;cursor:zoom-out}
#zoom img{max-width:96vw;max-height:94vh}
.muted{color:#9a8b72}
</style></head><body>
<header><h1>Card illustrations</h1><span id="progress"></span>
<label>Show <select id="filter"><option value="all">all cards</option><option value="todo">not picked yet</option><option value="repaint">marked for repaint</option></select></label>
<button class="primary" id="import">Import picks into the game</button><span id="status" class="muted"></span>
<span class="muted">Keys: 1–4 pick · ↑/↓ or j/k move · r repaint · z zoom</span></header>
<main id="list"></main><div id="zoom"><img alt=""></div>
<script>
let cards = [], focus = 0;
const $ = (s) => document.querySelector(s);
async function save(c) {
  await fetch('/api/pick', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: c.key, pick: c.pick, note: c.note }) });
  progress();
}
function progress() {
  const n = cards.filter((c) => c.pick).length, r = cards.filter((c) => c.note).length;
  $('#progress').textContent = n + ' of ' + cards.length + ' picked' + (r ? ' · ' + r + ' marked for repaint' : '');
}
function visible() {
  const f = $('#filter').value;
  return cards.filter((c) => f === 'all' || (f === 'todo' && !c.pick) || (f === 'repaint' && c.note));
}
function render() {
  const list = $('#list'); list.innerHTML = '';
  visible().forEach((c, i) => {
    const el = document.createElement('section'); el.className = 'card' + (i === focus ? ' focus' : ''); el.dataset.i = i;
    const state = c.note ? '<span class="state repaint">repaint: ' + c.note.replace(/</g, '&lt;') + '</span>' : c.pick ? '<span class="state picked">picked ' + c.pick + '</span>' : '<span class="state">not picked (in game now: ' + (c.imported ?? 'none') + ')</span>';
    el.innerHTML = '<h2>' + c.name + ' ' + state + '</h2><div class="opts"></div><div class="note"><span class="muted">Repaint note:</span><input placeholder="e.g. wizard faces away; door hidden" value="' + (c.note || '').replace(/"/g, '&quot;') + '"></div>';
    c.options.forEach((o, k) => {
      const d = document.createElement('div'); d.className = 'opt' + (c.pick === o.pick ? ' chosen' : '');
      d.innerHTML = '<img loading="lazy" src="/thumb/' + o.file + '"><span class="n">' + (k + 1) + '</span><button class="zoom" title="Zoom">⤢</button><div class="about">' + o.about + ' · ' + o.pick + '</div>';
      d.onclick = (e) => { if (e.target.classList.contains('zoom')) { zoom(o); return; } choose(c, o.pick, i); };
      el.querySelector('.opts').append(d);
    });
    const inp = el.querySelector('input');
    inp.onchange = () => { c.note = inp.value.trim(); save(c); render(); };
    el.onmouseenter = () => { if (focus !== i) { focus = i; mark(); } };
    list.append(el);
  });
  progress();
}
function mark() { document.querySelectorAll('.card').forEach((el) => el.classList.toggle('focus', Number(el.dataset.i) === focus)); }
function choose(c, pick, i) { c.pick = c.pick === pick ? null : pick; save(c); focus = i; render(); }
function zoom(o) { $('#zoom img').src = '/full/' + o.file; $('#zoom').style.display = 'flex'; }
$('#zoom').onclick = () => ($('#zoom').style.display = 'none');
$('#filter').onchange = () => { focus = 0; render(); };
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  const v = visible(), c = v[focus]; if (!c) return;
  const go = (d) => { focus = Math.max(0, Math.min(v.length - 1, focus + d)); mark(); document.querySelector('.card.focus')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  if (/^[1-9]$/.test(e.key) && c.options[e.key - 1]) { choose(c, c.options[e.key - 1].pick, focus); go(1); }
  else if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); go(1); }
  else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); go(-1); }
  else if (e.key === 'z') zoom(c.options.find((o) => o.pick === c.pick) ?? c.options[0]);
  else if (e.key === 'r') document.querySelector('.card.focus input')?.focus();
  else if (e.key === 'Escape') $('#zoom').style.display = 'none';
});
$('#import').onclick = async () => {
  $('#status').textContent = 'importing…';
  const r = await fetch('/api/import', { method: 'POST' }).then((x) => x.json());
  $('#status').textContent = r.ok ? r.out.trim().split('\\n').pop() + ' — reload the game to see them' : 'import failed: ' + r.out.slice(-300);
};
fetch('/api/cards').then((r) => r.json()).then((x) => { cards = x; render(); });
</script></body></html>`;

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  try {
    if (url.pathname === '/') return send(200, PAGE, 'text/html; charset=utf-8');
    if (url.pathname === '/api/cards') return send(200, cards());
    const file = decodeURIComponent(url.pathname.split('/').pop() ?? '');
    if ((url.pathname.startsWith('/thumb/') || url.pathname.startsWith('/full/')) && /^ill-[a-z0-9-]+\.png$/.test(file)) {
      if (!existsSync(join(comfy, file))) return send(404, { error: 'no such painting' });
      const path = url.pathname.startsWith('/thumb/') ? thumb(file) : Promise.resolve(join(comfy, file));
      path.then(
        (p) => {
          res.writeHead(200, { 'content-type': p.endsWith('.jpg') ? 'image/jpeg' : 'image/png', 'cache-control': 'max-age=3600' });
          createReadStream(p).pipe(res);
        },
        (e) => send(500, { error: String(e) }),
      );
      return;
    }
    if (url.pathname === '/api/pick' && req.method === 'POST') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        const { key, pick, note } = JSON.parse(body);
        const data = load();
        const c = data.illustrations[key];
        if (!c) return send(404, { error: 'no such card' });
        if (pick && !/^([vr]\d+-)?\d+$/.test(pick)) return send(400, { error: 'bad pick' });
        if (pick) c.pick = pick;
        else delete c.pick;
        if (note) c.note = String(note).slice(0, 300);
        else delete c.note;
        writeFileSync(dataFile, JSON.stringify(data, null, 1) + '\n');
        send(200, { ok: true });
      });
      return;
    }
    if (url.pathname === '/api/import' && req.method === 'POST') {
      execFile('node', [join(root, 'tools/import-illustrations.mjs')], { cwd: root }, (err, out, errOut) => send(200, { ok: !err, out: out + errOut }));
      return;
    }
    send(404, { error: 'not found' });
  } catch (e) {
    send(500, { error: String(e) });
  }
}).listen(port, () => {
  console.log(`art picker: http://localhost:${port}`);
  // warm the thumbnails in the background (one at a time, without blocking the page), so scrolling is quick
  const todo = cards().flatMap((c) => c.options.map((o) => o.file));
  const next = () => {
    const f = todo.shift();
    if (!f) return console.log('thumbnails ready');
    thumb(f).then(next, next);
  };
  next();
});

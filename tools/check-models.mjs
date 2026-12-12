// 3D model budgets and manifest sanity (wiz-war-8ew.2): every model listed in data/art/manifest.json must
// exist, be a glTF binary, and stay within its size budget. Usage: node tools/check-models.mjs
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const KB = 1024;
// pieces with skeletal animation get more room than static props
// the artifact kit is one file for every table artifact (~19 props sharing one atlas), not one prop
const BUDGET = {
  wizard: 1536 * KB,
  guide: 1536 * KB,
  'guide-moon': 1536 * KB,
  table: 1536 * KB,
  artifacts: 1024 * KB,
  wall: 256 * KB,
  item: 256 * KB,
  'created-wall': 256 * KB,
  column: 256 * KB,
  door: 256 * KB,
  portal: 256 * KB,
  // Bestial Forces creatures (creature-<kind>): rigged, textured, 6-8 clips; Owyn 2026-12-11
  creature: 512 * KB,
  default: 512 * KB,
};
// 12 MB since 2026-12-11 (Owyn): the Bestial Forces creatures and relics; creatures load only in matches that use them
const TOTAL = 12 * 1024 * KB;
const entries = JSON.parse(readFileSync(join(root, 'data/art/manifest.json'), 'utf8')).entries.filter((e) => e.kind === 'model');
// wizard and form models must carry every required animation clip (data/art/clips.json)
const clips = JSON.parse(readFileSync(join(root, 'data/art/clips.json'), 'utf8'));
const required = clips.clips.filter((c) => !clips.optional.includes(c));
/** The JSON chunk of a .glb. */
function glbJson(buf) {
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}
/** Animation names in a .glb (read from its JSON chunk). */
function glbAnimations(buf) {
  return (glbJson(buf).animations ?? []).map((a) => a.name);
}
const kit = JSON.parse(readFileSync(join(root, 'data/art/wizard-kit.json'), 'utf8'));
const treasureKit = JSON.parse(readFileSync(join(root, 'data/art/treasure-kit.json'), 'utf8'));
const artifactKit = JSON.parse(readFileSync(join(root, 'data/art/artifact-kit.json'), 'utf8'));
let total = 0;
let failed = false;
const bad = (msg) => {
  console.error(`✗ ${msg}`);
  failed = true;
};
for (const e of entries) {
  if (!e.model) continue;
  const file = join(root, e.model);
  if (!existsSync(file)) {
    bad(`${e.id}: ${e.model} not found`);
    continue;
  }
  const size = statSync(file).size;
  total += size;
  if (!e.model.endsWith('.glb') || readFileSync(file).subarray(0, 4).toString() !== 'glTF') bad(`${e.id}: ${e.model} is not a .glb (glTF binary)`);
  if (e.id === 'wizard' || e.id.startsWith('form-')) {
    const have = new Set(glbAnimations(readFileSync(file)));
    const missing = required.filter((c) => !have.has(c));
    if (missing.length) bad(`${e.id}: missing animation clips ${missing.join(', ')}`);
  }
  // creatures carry every required clip of clips.json "creature" (Bestial Forces)
  if (e.id.startsWith('creature-')) {
    const have = new Set(glbAnimations(readFileSync(file)));
    const missing = clips.creature.clips.filter((c) => !have.has(c));
    if (missing.length) bad(`${e.id}: missing creature clips ${missing.join(', ')}`);
  }
  if (e.id === 'wizard') {
    // every part the game can show (data/art/wizard-kit.json) must be a mesh node in the model
    const nodes = new Set(
      glbJson(readFileSync(file))
        .nodes?.filter((n) => n.mesh !== undefined)
        .map((n) => n.name),
    );
    const parts = [...kit.shared, ...Object.entries(kit.slots).flatMap(([s, vs]) => vs.map((v) => `${s}-${v}`))];
    const missing = parts.filter((p) => !nodes.has(p));
    if (missing.length) bad(`${e.id}: missing kit parts ${missing.join(', ')} (data/art/wizard-kit.json)`);
  }
  if (e.id === 'guide' || e.id === 'guide-moon') {
    // the tutorial guide: its own clips, and a viseme morph target per mouth shape (clips.json "guide")
    const json = glbJson(readFileSync(file));
    const have = new Set((json.animations ?? []).map((a) => a.name));
    const missing = clips.guide.clips.filter((c) => !have.has(c));
    if (missing.length) bad(`${e.id}: missing animation clips ${missing.join(', ')}`);
    const targets = new Set((json.meshes ?? []).flatMap((m) => m.extras?.targetNames ?? []));
    const noShape = clips.guide.visemes.filter((v) => v !== 'rest' && !targets.has(`viseme-${v}`));
    if (noShape.length) bad(`${e.id}: missing viseme shape keys ${noShape.join(', ')}`);
  }
  if (e.id === 'treasure') {
    // every chest style (and carried-only part) the game can show must be a mesh node in the model
    const nodes = new Set(
      glbJson(readFileSync(file))
        .nodes?.filter((n) => n.mesh !== undefined)
        .map((n) => n.name),
    );
    const parts = [...treasureKit.styles.map((s) => `chest-${s}`), ...Object.values(treasureKit.carried)];
    const missing = parts.filter((p) => !nodes.has(p));
    if (missing.length) bad(`${e.id}: missing chest parts ${missing.join(', ')} (data/art/treasure-kit.json)`);
  }
  if (e.id === 'artifacts') {
    // every table artifact is a mesh node in the kit model (data/art/artifact-kit.json)
    const nodes = new Set(
      glbJson(readFileSync(file))
        .nodes?.filter((n) => n.mesh !== undefined)
        .map((n) => n.name),
    );
    const missing = Object.keys(artifactKit.artifacts)
      .map((a) => `artifact-${a}`)
      .filter((p) => !nodes.has(p));
    if (missing.length) bad(`${e.id}: missing artifacts ${missing.join(', ')} (data/art/artifact-kit.json)`);
  }
  const max =
    BUDGET[
      e.id.startsWith('form-')
        ? 'wizard'
        : e.id.startsWith('item-')
          ? 'item'
          : e.id.startsWith('wall-')
            ? 'wall'
            : e.id.startsWith('column-')
              ? 'column'
              : e.id.startsWith('creature-')
                ? 'creature'
                : e.id
    ] ?? BUDGET.default;
  if (size > max) bad(`${e.id}: ${(size / KB).toFixed(0)} KB (budget ${max / KB} KB)`);
  // the client adds ?v=<rev> to the URL; a stale rev would let browsers keep an old copy cached
  const rev = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);
  if (e.rev !== rev) bad(`${e.id}: manifest rev ${e.rev ?? '(none)'} doesn't match the file (${rev}); run npm run art:manifest`);
}
const modeled = entries.filter((e) => e.model).length;
console.log(`${failed ? '✗' : '✓'} 3D models: ${modeled}/${entries.length} modeled (others use stand-ins), ${(total / KB).toFixed(0)} KB total (budget ${TOTAL / KB} KB)`);
if (total > TOTAL) bad('total model size over budget');
// effects assets (specs/003-special-effects): painted flipbooks and small meshes, 3 MB in all
const FX_TOTAL = 3 * 1024 * KB;
const fx = JSON.parse(readFileSync(join(root, 'data/art/manifest.json'), 'utf8')).entries.filter((e) => e.kind === 'fx' && (e.image || e.model));
let fxTotal = 0;
for (const e of fx) {
  const p = join(root, e.model ?? e.image);
  if (!existsSync(p)) bad(`${e.id}: missing ${e.model ?? e.image}`);
  else fxTotal += statSync(p).size;
}
console.log(`${fxTotal > FX_TOTAL ? '✗' : '✓'} effects: ${fx.length} assets, ${(fxTotal / KB).toFixed(0)} KB total (budget ${FX_TOTAL / KB} KB)`);
if (fxTotal > FX_TOTAL) bad('effects assets over budget');
process.exit(failed ? 1 : 0);

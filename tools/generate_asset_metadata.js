#!/usr/bin/env node
const fs = require('fs').promises;
const path = require('path');

function titleCase(str) {
  return str
    .replace(/[-_]+/g, ' ')
    .replace(/\.[^/.]+$/, '')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim();
}

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      const sub = await walk(full);
      files.push(...sub);
    } else {
      files.push(full);
    }
  }
  return files;
}

async function buildCards() {
  const base = path.join(__dirname, '..', 'assets', 'cards');
  try {
    await fs.access(base);
  } catch (err) {
    console.error('assets/cards directory not found — skipping cards generation');
    return;
  }
  const files = await walk(base);
  const images = files.filter(f => /\.(png|jpg|jpeg)$/i.test(f));
  const cards = images.map(f => {
    const rel = path.relative(path.join(__dirname, '..'), f).replace(/\\/g, '/');
    const parts = rel.split('/');
    // expected: assets/cards/<School>/<filename>
    const school = parts.length >= 3 ? parts[2] : 'unknown';
    const filename = path.basename(f);
    const id = filename.replace(/\.[^/.]+$/, '');
    return {
      id,
      name: titleCase(id),
      school,
      imagePath: rel,
    };
  });
  const outDir = path.join(__dirname, '..', 'data', 'cards');
  await fs.mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, 'index.json');
  await fs.writeFile(outFile, JSON.stringify(cards, null, 2), 'utf8');
  console.log('Wrote', outFile, '(', cards.length, 'cards )');
}

async function buildBoards() {
  const base = path.join(__dirname, '..', 'assets', 'boards');
  try {
    await fs.access(base);
  } catch (err) {
    console.error('assets/boards directory not found — skipping boards generation');
    return;
  }
  const files = await walk(base);
  const images = files.filter(f => /\.(png|jpg|jpeg)$/i.test(f));
  const boards = images.map(f => {
    const rel = path.relative(path.join(__dirname, '..'), f).replace(/\\/g, '/');
    const filename = path.basename(f);
    const id = filename.replace(/\.[^/.]+$/, '');
    return {
      id,
      name: titleCase(id),
      imagePath: rel,
    };
  });
  const outDir = path.join(__dirname, '..', 'data', 'boards');
  await fs.mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, 'index.json');
  await fs.writeFile(outFile, JSON.stringify(boards, null, 2), 'utf8');
  console.log('Wrote', outFile, '(', boards.length, 'boards )');
}

function deriveSchool(card) {
  if (card.school) return card.school;
  const id = String(card.id || '');
  const prefix = id.split('-')[0];
  return prefix ? prefix[0].toUpperCase() + prefix.slice(1) : null;
}

function deriveCost(card) {
  if (Number.isInteger(card.cost)) return card.cost;
  const m = String(card.name || '').match(/\b(\d+)\b/);
  return m ? Number(m[1]) : null;
}

function normalizeManualVerification(card) {
  const mv = card.manualVerification || {};
  const out = {};
  if (mv.verified_by != null) out.verified_by = mv.verified_by;
  if (mv.verified_at != null) out.verified_at = mv.verified_at;
  if (mv.notes != null) out.notes = mv.notes;
  if (mv.verifyPath != null) out.verifyPath = mv.verifyPath;
  return Object.keys(out).length
    ? out
    : { verified_by: null, verified_at: null, notes: null, verifyPath: null };
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (err) {
    return fallback;
  }
}

async function buildAssetMetadata() {
  const root = path.join(__dirname, '..');
  const cardsPath = path.join(root, 'data', 'cards.json');
  const manifestPath = path.join(root, 'assets', 'manifest.json');
  const outFile = path.join(root, 'data', 'assets_metadata.json');

  const cards = await readJson(cardsPath, []);
  const manifest = await readJson(manifestPath, []);
  const manifestByCardId = new Map(manifest.map(entry => [entry.card_id || entry.id, entry]));
  const verifiedAt = new Date().toISOString();

  const metadata = cards.map(card => {
    const manifestEntry = manifestByCardId.get(card.id) || manifestByCardId.get(card.name) || {};
    return {
      id: card.id,
      card_id: card.id,
      name: card.name,
      school: deriveSchool(card),
      cost: deriveCost(card),
      canonical_text: card.canonicalEffectText ?? null,
      imagePath: manifestEntry.image_path || card.imagePath || null,
      source: manifestEntry.source || card.source || 'assets_import',
      verified_at: verifiedAt,
      manualVerification: normalizeManualVerification(card),
    };
  });

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(metadata, null, 2) + '\n', 'utf8');
  console.log('Wrote', outFile, '(', metadata.length, 'records )');
}

async function main() {
  try {
    await buildCards();
    await buildBoards();
    await buildAssetMetadata();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

main();

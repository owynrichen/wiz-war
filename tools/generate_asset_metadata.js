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

async function main() {
  try {
    await buildCards();
    await buildBoards();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

main();

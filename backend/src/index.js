const express = require('express');
const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');

const app = express();
app.use(express.json({ limit: '1mb' }));

const ROOT = process.cwd();
const MANIFEST_PATH = path.join(ROOT, 'assets', 'manifest.json');
const CARDS_PATH = path.join(ROOT, 'data', 'cards.json');
const MANUAL_VERIF_DIR = path.join(ROOT, 'data', 'manual_verifications');
const ASSETS_DIR = ROOT; // image paths in manifest are repo-relative

function loadManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch (err) {
    console.error('failed to load manifest', err);
    return [];
  }
}

function ensureManualVerifDir() {
  if (!fs.existsSync(MANUAL_VERIF_DIR)) fs.mkdirSync(MANUAL_VERIF_DIR, { recursive: true });
}

// GET /api/assets -> full manifest
app.get('/api/assets', (req, res) => {
  const manifest = loadManifest();
  res.json(manifest);
});

// GET /api/assets/:id/image -> send image file for asset id or card_id
app.get('/api/assets/:id/image', (req, res) => {
  const id = req.params.id;
  const manifest = loadManifest();
  const entry = manifest.find(e => e.id === id || e.card_id === id);
  if (!entry || !entry.image_path) return res.status(404).json({ error: 'asset or image not found' });
  const abs = path.join(ROOT, entry.image_path);
  if (!fs.existsSync(abs)) return res.status(404).json({ error: 'image file missing on disk', path: entry.image_path });
  res.sendFile(abs);
});

// POST /api/assets/:id/metadata -> validate metadata and save manual verification
app.post('/api/assets/:id/metadata', (req, res) => {
  const id = req.params.id;
  const payload = req.body || {};

  // Load schema
  let schema = null;
  try {
    schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'AssetMetadata.schema.json'), 'utf8'));
  } catch (err) {
    console.error('failed to load AssetMetadata.schema.json', err);
    return res.status(500).json({ error: 'server schema load error' });
  }

  const ajv = new Ajv();
  const validate = ajv.compile(schema);
  const valid = validate(payload);
  if (!valid) return res.status(400).json({ error: 'validation_failed', details: validate.errors });

  // Find manifest entry to derive card_id if present
  const manifest = loadManifest();
  const entry = manifest.find(e => e.id === id || e.card_id === id);
  const cardId = entry && entry.card_id ? entry.card_id : id;

  // Save manual verification file
  ensureManualVerifDir();
  const timestamp = new Date().toISOString();
  const verifyObj = Object.assign({
    cardId: cardId,
    metadata: payload,
    verified_at: timestamp
  }, payload.manualVerification || {});

  const safeName = cardId.replace(/[^a-zA-Z0-9_.-]/g, '-');
  const verifyPath = path.join(MANUAL_VERIF_DIR, `${safeName}.verify.json`);
  try {
    fs.writeFileSync(verifyPath, JSON.stringify(verifyObj, null, 2), 'utf8');
  } catch (err) {
    console.error('failed to write verification file', err);
    return res.status(500).json({ error: 'failed_to_write_verify' });
  }

  // Also attempt to merge metadata into data/cards.json if a card record exists
  try {
    if (fs.existsSync(CARDS_PATH)) {
      const cards = JSON.parse(fs.readFileSync(CARDS_PATH, 'utf8'));
      const idx = cards.findIndex(c => c.id === cardId);
      if (idx !== -1) {
        cards[idx] = Object.assign({}, cards[idx], payload);
        // update manualVerification.verifyPath to point to new path
        if (!cards[idx].manualVerification) cards[idx].manualVerification = {};
        cards[idx].manualVerification.verifyPath = path.relative(ROOT, verifyPath).replace(/\\/g,'/');
        fs.writeFileSync(CARDS_PATH, JSON.stringify(cards, null, 2), 'utf8');
      }
    }
  } catch (err) {
    console.error('failed to update cards.json', err);
  }

  res.status(201).json({ verifyPath: path.relative(ROOT, verifyPath).replace(/\\/g,'/'), savedAt: timestamp });
});

const port = process.env.PORT || 8080;
app.listen(port, () => console.log(`wizwar backend listening on ${port}`));

const express = require('express');
const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');

function createApp(options = {}) {
  const root = options.root || path.resolve(__dirname, '..', '..');
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const manifestPath = path.join(root, 'assets', 'manifest.json');
  const cardsPath = path.join(root, 'data', 'cards.json');
  const assetsMetadataPath = path.join(root, 'data', 'assets_metadata.json');
  const assetsMetadataBackupDir = path.join(root, 'assets', 'metadata-backups');
  const manualVerifDir = path.join(root, 'data', 'manual_verifications');

  function loadManifest() {
    try {
      return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      console.error('failed to load manifest', err);
      return [];
    }
  }

  function ensureManualVerifDir() {
    if (!fs.existsSync(manualVerifDir)) fs.mkdirSync(manualVerifDir, { recursive: true });
  }

  function ensureAssetsMetadataBackupDir() {
    if (!fs.existsSync(assetsMetadataBackupDir)) {
      fs.mkdirSync(assetsMetadataBackupDir, { recursive: true });
    }
  }

  function loadAssetsMetadata() {
    try {
      return JSON.parse(fs.readFileSync(assetsMetadataPath, 'utf8'));
    } catch (err) {
      return [];
    }
  }

  function loadCards() {
    try {
      return JSON.parse(fs.readFileSync(cardsPath, 'utf8'));
    } catch (err) {
      return [];
    }
  }

  function normalizeText(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function loadOcrTranscript(id) {
    const normalized = id.replace(/-png$/i, '');
    const manifest = loadManifest();
    const entry = manifest.find(e => e.id === id || e.card_id === id || e.id === normalized || e.card_id === normalized);
    const candidatePaths = [];

    if (entry && entry.ocr_path) {
      candidatePaths.push(path.join(root, entry.ocr_path));
    }

    candidatePaths.push(
      path.join(root, 'specs', '001-wizwar-multiplayer', 'sources', 'ocr', `${id}.txt`),
      path.join(root, 'specs', '001-wizwar-multiplayer', 'sources', 'ocr', `${normalized}.txt`)
    );

    for (const candidate of candidatePaths) {
      if (!fs.existsSync(candidate)) continue;
      return {
        rawText: fs.readFileSync(candidate, 'utf8'),
        sourcePath: path.relative(root, candidate).replace(/\\/g, '/'),
      };
    }

    return { rawText: null, sourcePath: null };
  }

  function deriveOcrSignals(source, rawText) {
    const normalizedTranscript = normalizeText(rawText);
    const normalizedName = normalizeText(source.name);
    const normalizedSchool = normalizeText(source.school);
    const costText = source.cost == null ? '' : String(source.cost);
    const canonicalText = normalizeText(source.canonicalEffectText || source.canonical_text);

    return {
      name: Boolean(normalizedName && normalizedTranscript.includes(normalizedName)),
      school: Boolean(normalizedSchool && normalizedTranscript.includes(normalizedSchool)),
      cost: Boolean(costText && new RegExp(`\\b${costText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(normalizedTranscript)),
      rulesText: Boolean(canonicalText && normalizedTranscript.includes(canonicalText)),
      art: false,
    };
  }

  function buildOcrResponse(id) {
    const card = findCardRecord(id);
    const asset = findAssetMetadataRecord(id);
    if (!card && !asset) return null;

    const source = card || asset;
    const transcript = loadOcrTranscript(id);

    return {
      id: source.id,
      card_id: source.card_id || source.id,
      name: source.name || null,
      imagePath: source.imagePath || null,
      transcriptionConfidence: source.transcriptionConfidence ?? null,
      notes: source.notes ?? null,
      canonicalEffectText: source.canonicalEffectText ?? null,
      canonical_text: source.canonical_text ?? null,
      parsedEffectAST: source.parsedEffectAST ?? null,
      rawOcrText: transcript.rawText,
      rawOcrPath: transcript.sourcePath,
      fieldPresence: deriveOcrSignals(source, transcript.rawText),
    };
  }

  function findAssetMetadataImage(id) {
    const items = loadAssetsMetadata();
    const normalized = id.replace(/-png$/i, '');
    const withSuffix = `${normalized}-png`;
    const entry = items.find(item => {
      const ids = [item.id, item.card_id];
      return ids.includes(id) || ids.includes(normalized) || ids.includes(withSuffix);
    });
    if (!entry || !entry.imagePath) return null;

    const abs = path.join(root, entry.imagePath);
    return fs.existsSync(abs) ? abs : null;
  }

  function findRawAssetImage(id) {
    const rawDir = path.join(root, 'assets', 'raw');
    const exts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

    for (const ext of exts) {
      const candidate = path.join(rawDir, `${id}${ext}`);
      if (fs.existsSync(candidate)) return candidate;
    }

    if (!fs.existsSync(rawDir)) return null;

    const entries = fs.readdirSync(rawDir);
    const match = entries.find(name => {
      const ext = path.extname(name).toLowerCase();
      return exts.includes(ext) && path.basename(name, ext) === id;
    });

    return match ? path.join(rawDir, match) : null;
  }

  function findCardRecord(id) {
    const cards = loadCards();
    const normalized = id.replace(/-png$/i, '');
    const withSuffix = `${normalized}-png`;
    return cards.find(card => {
      const ids = [card.id, card.card_id];
      return ids.includes(id) || ids.includes(normalized) || ids.includes(withSuffix);
    }) || null;
  }

  function findAssetMetadataRecord(id) {
    const items = loadAssetsMetadata();
    const normalized = id.replace(/-png$/i, '');
    const withSuffix = `${normalized}-png`;
    return items.find(item => {
      const ids = [item.id, item.card_id];
      return ids.includes(id) || ids.includes(normalized) || ids.includes(withSuffix);
    }) || null;
  }

  function saveAssetsMetadata(items) {
    ensureAssetsMetadataBackupDir();

    if (fs.existsSync(assetsMetadataPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.join(assetsMetadataBackupDir, `${stamp}.json`);
      fs.copyFileSync(assetsMetadataPath, backupPath);
    }

    fs.writeFileSync(assetsMetadataPath, JSON.stringify(items, null, 2), 'utf8');
  }

  app.get('/api/assets', (req, res) => {
    res.json(loadAssetsMetadata());
  });

  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/assets/:id/image', (req, res) => {
    const id = req.params.id;
    const metadataImage = findAssetMetadataImage(id);
    if (metadataImage) return res.sendFile(metadataImage);

    const rawImage = findRawAssetImage(id);
    if (rawImage) return res.sendFile(rawImage);

    const manifest = loadManifest();
    const entry = manifest.find(e => e.id === id || e.card_id === id);
    if (!entry || !entry.image_path) return res.status(404).json({ error: 'asset or image not found' });
    const abs = path.join(root, entry.image_path);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: 'image file missing on disk', path: entry.image_path });
    res.sendFile(abs);
  });

  app.get('/api/assets/:id/ocr', (req, res) => {
    const response = buildOcrResponse(req.params.id);
    if (!response) return res.status(404).json({ error: 'card not found' });
    res.json(response);
  });

  app.post('/api/assets/:id/ocr/recapture', (req, res) => {
    const response = buildOcrResponse(req.params.id);
    if (!response) return res.status(404).json({ error: 'card not found' });

    res.status(200).json({
      ...response,
      capturedAt: new Date().toISOString(),
    });
  });

  app.post('/api/assets/:id/metadata', (req, res) => {
    const id = req.params.id;
    const payload = req.body || {};

    let schema = null;
    try {
      schema = JSON.parse(fs.readFileSync(path.join(root, 'contracts', 'AssetMetadata.schema.json'), 'utf8'));
    } catch (err) {
      console.error('failed to load AssetMetadata.schema.json', err);
      return res.status(500).json({ error: 'server schema load error' });
    }

    const ajv = new Ajv({ validateFormats: false });
    const validate = ajv.compile(schema);
    const valid = validate(payload);
    if (!valid) return res.status(400).json({ error: 'validation_failed', details: validate.errors });

    const manifest = loadManifest();
    const entry = manifest.find(e => e.id === id || e.card_id === id);
    const cardId = entry && entry.card_id ? entry.card_id : id;

    ensureManualVerifDir();
    const timestamp = new Date().toISOString();
    const verifyObj = Object.assign({
      cardId,
      metadata: payload,
      verified_at: timestamp
    }, payload.manualVerification || {});

    const safeName = cardId.replace(/[^a-zA-Z0-9_.-]/g, '-');
    const verifyPath = path.join(manualVerifDir, `${safeName}.verify.json`);
    try {
      fs.writeFileSync(verifyPath, JSON.stringify(verifyObj, null, 2), 'utf8');
    } catch (err) {
      console.error('failed to write verification file', err);
      return res.status(500).json({ error: 'failed_to_write_verify' });
    }

    try {
      if (fs.existsSync(cardsPath)) {
        const cards = JSON.parse(fs.readFileSync(cardsPath, 'utf8'));
        const idx = cards.findIndex(c => c.id === cardId);
        if (idx !== -1) {
          cards[idx] = Object.assign({}, cards[idx], payload);
          if (!cards[idx].manualVerification) cards[idx].manualVerification = {};
          cards[idx].manualVerification.verifyPath = path.relative(root, verifyPath).replace(/\\/g, '/');
          fs.writeFileSync(cardsPath, JSON.stringify(cards, null, 2), 'utf8');
        }
      }
    } catch (err) {
      console.error('failed to update cards.json', err);
    }

    try {
      const items = loadAssetsMetadata();
      const idx = items.findIndex(item => item.id === id || item.card_id === id || item.id === cardId || item.card_id === cardId);
      const next = Object.assign({}, payload, {
        id: entry && entry.id ? entry.id : id,
        card_id: cardId,
        verified_at: timestamp,
        manualVerification: Object.assign({}, payload.manualVerification || {}, {
          verifyPath: path.relative(root, verifyPath).replace(/\\/g, '/')
        })
      });

      if (idx !== -1) {
        items[idx] = Object.assign({}, items[idx], next);
      } else {
        items.push(next);
      }

      saveAssetsMetadata(items);
    } catch (err) {
      console.error('failed to update assets_metadata.json', err);
      return res.status(500).json({ error: 'failed_to_update_assets_metadata' });
    }

    res.status(201).json({ verifyPath: path.relative(root, verifyPath).replace(/\\/g, '/'), savedAt: timestamp });
  });

  return app;
}

module.exports = { createApp };

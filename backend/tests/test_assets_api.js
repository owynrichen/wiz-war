const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createApp } = require('../src/app');

function request(server, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request(
      {
        method,
        port: server.address().port,
        path: urlPath,
        hostname: '127.0.0.1',
        headers: payload
          ? { 'content-type': 'application/json', 'content-length': payload.length }
          : {},
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function createFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiz-war-backend-'));
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'contracts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });

  fs.writeFileSync(path.join(root, 'assets', 'manifest.json'), JSON.stringify([
    { id: 'asset-1', image_path: 'assets/sample.png' }
  ]));
  fs.writeFileSync(path.join(root, 'contracts', 'AssetMetadata.schema.json'), JSON.stringify({
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' } },
    additionalProperties: true
  }));
  fs.writeFileSync(path.join(root, 'data', 'cards.json'), JSON.stringify([
    {
      id: 'asset-1',
      card_id: 'asset-1',
      name: 'Asset One',
      imagePath: 'assets/raw/asset-1.png',
      transcriptionConfidence: 0.88,
      notes: 'fixture card',
      canonicalEffectText: 'Deal 1 damage.',
      canonical_text: 'Deal 1 damage.',
      parsedEffectAST: { type: 'Damage', amount: 1 }
    }
  ]));
  fs.writeFileSync(path.join(root, 'data', 'assets_metadata.json'), JSON.stringify([
    {
      id: 'asset-1',
      card_id: 'asset-1',
      name: 'Asset One',
      school: 'Mentalism',
      cost: 2,
      imagePath: 'assets/raw/asset-1.png',
      verified_at: '2026-05-04T00:00:00.000Z',
      manualVerification: { verified_by: 'tester', verified_at: '2026-05-04T00:00:00.000Z', notes: 'ok' }
    }
  ]));
  fs.mkdirSync(path.join(root, 'specs', '001-wizwar-multiplayer', 'sources', 'ocr'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'specs', '001-wizwar-multiplayer', 'sources', 'ocr', 'asset-1.txt'),
    'Asset One\nMentalism\nCost 2\nDeal 1 damage.'
  );
  fs.mkdirSync(path.join(root, 'assets', 'raw'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets', 'raw', 'asset-1.png'), 'PNG');

  return { root, app: createApp({ root }) };
}

async function main() {
  const { root, app } = await createFixture();
  const server = app.listen(0);

  try {
    let res = await request(server, 'GET', '/api/assets');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(JSON.parse(res.body), [{
      id: 'asset-1',
      card_id: 'asset-1',
      name: 'Asset One',
      school: 'Mentalism',
      cost: 2,
      imagePath: 'assets/raw/asset-1.png',
      verified_at: '2026-05-04T00:00:00.000Z',
      manualVerification: { verified_by: 'tester', verified_at: '2026-05-04T00:00:00.000Z', notes: 'ok' }
    }]);

    res = await request(server, 'GET', '/api/health');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(JSON.parse(res.body), { ok: true });

    res = await request(server, 'GET', '/api/assets/asset-1/image');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body, 'PNG');

    res = await request(server, 'GET', '/api/assets/asset-1/ocr');
    assert.strictEqual(res.status, 200);
    const ocr = JSON.parse(res.body);
    assert.strictEqual(ocr.id, 'asset-1');
    assert.strictEqual(ocr.canonicalEffectText, 'Deal 1 damage.');
    assert.strictEqual(ocr.rawOcrPath, 'specs/001-wizwar-multiplayer/sources/ocr/asset-1.txt');
    assert.ok(ocr.fieldPresence);

    res = await request(server, 'POST', '/api/assets/asset-1/ocr/recapture');
    assert.strictEqual(res.status, 200);
    const recaptured = JSON.parse(res.body);
    assert.strictEqual(recaptured.id, 'asset-1');
    assert.strictEqual(recaptured.canonicalEffectText, 'Deal 1 damage.');
    assert.ok(recaptured.capturedAt);

    res = await request(server, 'GET', '/api/assets/asset-1-png/image');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body, 'PNG');

    res = await request(server, 'POST', '/api/assets/asset-1/metadata', { name: 'Card Name' });
    assert.strictEqual(res.status, 201);

    const saved = JSON.parse(fs.readFileSync(path.join(root, 'data', 'manual_verifications', 'asset-1.verify.json'), 'utf8'));
    assert.strictEqual(saved.metadata.name, 'Card Name');
    const metadata = JSON.parse(fs.readFileSync(path.join(root, 'data', 'assets_metadata.json'), 'utf8'));
    assert.strictEqual(metadata[0].name, 'Card Name');
    assert.strictEqual(metadata[0].card_id, 'asset-1');

    res = await request(server, 'POST', '/api/assets/asset-1/metadata', { bad: true });
    assert.strictEqual(res.status, 400);
  } finally {
    server.close();
  }

  // Every generated asset metadata imagePath should resolve to a file on disk.
  {
    const metadata = JSON.parse(fs.readFileSync(path.join('/home/owyn/code/wiz-war', 'data', 'assets_metadata.json'), 'utf8'));
    for (const item of metadata) {
      if (!item.imagePath) continue;
      const abs = path.join('/home/owyn/code/wiz-war', item.imagePath);
      assert.ok(fs.existsSync(abs), `missing imagePath on disk: ${item.imagePath}`);
    }
  }

  // Canonical metadata image routes should resolve with and without the -png suffix.
  {
    const liveRoot = '/home/owyn/code/wiz-war';
    const previewAsset = JSON.parse(fs.readFileSync(path.join(liveRoot, 'data', 'assets_metadata.json'), 'utf8')).find(item => item.id === 'alchemy-acid-bath-2-png');
    assert.ok(previewAsset, 'expected acid bath preview asset');
    assert.ok(previewAsset.imagePath && fs.existsSync(path.join(liveRoot, previewAsset.imagePath)), `missing preview image: ${previewAsset.imagePath}`);
  }

  // Missing manifest should fall back to an empty list.
  {
    const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wiz-war-backend-empty-'));
    const emptyServer = createApp({ root: emptyRoot }).listen(0);
    try {
      const res = await request(emptyServer, 'GET', '/api/assets');
      assert.strictEqual(res.status, 200);
      assert.deepStrictEqual(JSON.parse(res.body), []);
    } finally {
      emptyServer.close();
    }
  }

  // Missing image should return a 404.
  {
    const imageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wiz-war-backend-image-'));
    fs.mkdirSync(path.join(imageRoot, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(imageRoot, 'assets', 'raw'), { recursive: true });
    fs.writeFileSync(path.join(imageRoot, 'assets', 'manifest.json'), JSON.stringify([
      { id: 'asset-missing-image', image_path: 'assets/does-not-exist.png' }
    ]));
    const imageServer = createApp({ root: imageRoot }).listen(0);
    try {
      const res = await request(imageServer, 'GET', '/api/assets/asset-missing-image/image');
      assert.strictEqual(res.status, 404);
    } finally {
      imageServer.close();
    }
  }

  // Missing schema should be a server error.
  {
    const schemaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wiz-war-backend-schema-'));
    fs.mkdirSync(path.join(schemaRoot, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(schemaRoot, 'data'), { recursive: true });
    fs.writeFileSync(path.join(schemaRoot, 'assets', 'manifest.json'), JSON.stringify([]));
    const schemaServer = createApp({ root: schemaRoot }).listen(0);
    try {
      const originalError = console.error;
      console.error = () => {};
      const res = await request(schemaServer, 'POST', '/api/assets/asset-2/metadata', { name: 'Card Name' });
      console.error = originalError;
      assert.strictEqual(res.status, 500);
    } finally {
      schemaServer.close();
    }
  }

  // Existing cards.json should be updated when a matching card is found.
  {
    const cardsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wiz-war-backend-cards-'));
    fs.mkdirSync(path.join(cardsRoot, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(cardsRoot, 'contracts'), { recursive: true });
    fs.mkdirSync(path.join(cardsRoot, 'data'), { recursive: true });
    fs.writeFileSync(path.join(cardsRoot, 'assets', 'manifest.json'), JSON.stringify([
      { id: 'asset-3', card_id: 'card-3', image_path: 'assets/sample.png' }
    ]));
    fs.writeFileSync(path.join(cardsRoot, 'contracts', 'AssetMetadata.schema.json'), JSON.stringify({
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
      additionalProperties: true
    }));
    fs.writeFileSync(path.join(cardsRoot, 'data', 'cards.json'), JSON.stringify([
      { id: 'card-3', title: 'Before' }
    ]));
    const cardsServer = createApp({ root: cardsRoot }).listen(0);
    try {
      const res = await request(cardsServer, 'POST', '/api/assets/asset-3/metadata', { name: 'Updated Name' });
      assert.strictEqual(res.status, 201);
      const res2 = await request(cardsServer, 'POST', '/api/assets/asset-3/metadata', { name: 'Updated Name Again' });
      assert.strictEqual(res2.status, 201);
      const cards = JSON.parse(fs.readFileSync(path.join(cardsRoot, 'data', 'cards.json'), 'utf8'));
      assert.strictEqual(cards[0].name, 'Updated Name Again');
      assert.ok(cards[0].manualVerification.verifyPath.includes('card-3.verify.json'));
      const metadata = JSON.parse(fs.readFileSync(path.join(cardsRoot, 'data', 'assets_metadata.json'), 'utf8'));
      assert.strictEqual(metadata[0].name, 'Updated Name Again');
      assert.strictEqual(metadata[0].card_id, 'card-3');
      const backups = fs.readdirSync(path.join(cardsRoot, 'assets', 'metadata-backups'));
      assert.ok(backups.length >= 1);
    } finally {
      cardsServer.close();
    }
  }

  console.log('backend asset api tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

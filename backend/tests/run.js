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

async function main() {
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

  const app = createApp({ root });
  const server = app.listen(0);

  try {
    let res = await request(server, 'GET', '/api/assets');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(JSON.parse(res.body), [{ id: 'asset-1', image_path: 'assets/sample.png' }]);

    res = await request(server, 'POST', '/api/assets/asset-1/metadata', { name: 'Card Name' });
    assert.strictEqual(res.status, 201);
    assert.ok(JSON.parse(res.body).verifyPath.includes('asset-1.verify.json'));

    const saved = JSON.parse(fs.readFileSync(path.join(root, 'data', 'manual_verifications', 'asset-1.verify.json'), 'utf8'));
    assert.strictEqual(saved.metadata.name, 'Card Name');

    res = await request(server, 'POST', '/api/assets/asset-1/metadata', { bad: true });
    assert.strictEqual(res.status, 400);
  } finally {
    server.close();
  }

  console.log('backend tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

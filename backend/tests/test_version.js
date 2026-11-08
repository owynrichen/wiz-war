const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createApp } = require('../src/app');
const { getVersion } = require('../src/version');

function get(server, urlPath) {
  return new Promise((resolve, reject) => {
    http
      .get({ port: server.address().port, path: urlPath, hostname: '127.0.0.1' }, (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      })
      .on('error', reject);
  });
}

module.exports = (async () => {
  // derived from git in this repository
  assert.match(getVersion(), /^\d+\.\d+\.\d+\+(\d+\.[0-9a-f]+|unknown)$/);
  // APP_VERSION override
  assert.strictEqual(getVersion(undefined, { APP_VERSION: '9.9.9' }), '9.9.9');
  // no git and no package.json
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'wiz-war-version-'));
  assert.strictEqual(getVersion(empty, {}), '0.0.0+unknown');

  const app = createApp({ root: empty, version: '1.2.3+4.abcdef0' });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  try {
    const res = await get(server, '/api/version');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(JSON.parse(res.body), { version: '1.2.3+4.abcdef0' });
  } finally {
    server.close();
  }
  console.log('backend version tests passed');
})();

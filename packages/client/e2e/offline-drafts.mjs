// Workshop drafts against the AI offline (specs/017-offline-play, decision 7): a draft in this browser's Workshop
// joins an offline match's deck through the in-browser host, and the match starts with it.
// Usage: BASE=http://localhost:3000 node e2e/offline-drafts.mjs
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';

const base = process.env.BASE ?? 'http://localhost:3000';
// a valid custom card (the restore fixture's), saved as a Workshop draft
const card = { ...JSON.parse(readFileSync(new URL('../../server/test/fixtures/stored/match-custom.json', import.meta.url), 'utf8')).customCards.pack.cards[0], id: 'u-e2edraft01' };
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let inDeck = null;
try {
  await page.goto(`${base}/?view=2d&offline`);
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  await page.evaluate(
    (c) =>
      new Promise((ok, no) => {
        const r = indexedDB.open('wizwar-workshop', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('drafts');
        r.onsuccess = () => {
          const tx = r.result.transaction('drafts', 'readwrite');
          tx.objectStore('drafts').put({ card: c, updatedAt: Date.now() }, c.id);
          tx.oncomplete = ok;
          tx.onerror = no;
        };
      }),
    card,
  );
  // the host reads the drafts when a page connects
  await page.reload();
  await page.getByRole('button', { name: 'Create match' }).waitFor({ timeout: 30000 });
  await page.getByLabel('Players').selectOption('2');
  await page.getByRole('button', { name: 'Create match' }).click();
  await page.getByLabel(/Add my Card Workshop drafts/).click({ timeout: 20000 });
  inDeck = await page
    .getByText('(1 card ready to play)')
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  if (!inDeck) errors.push('the draft never joined the deck');
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.locator('svg.board').waitFor({ timeout: 60000 });
} catch (e) {
  errors.push(String(e.message).split('\n')[0]);
}
console.log(JSON.stringify({ inDeck, errors }));
await browser.close();
process.exit(errors.length ? 1 : 0);

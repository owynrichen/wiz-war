const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto('http://localhost:3190/library/wizards/wizard');
  await p.locator('.library-stage canvas').waitFor({ timeout: 20000 });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: '/private/var/folders/sm/6395bsm1247byfyxkc2lpwn80000gn/T/opencode/lib-wiz.png' });
  await p.goto('http://localhost:3190/library/cards/elemental-fireball');
  await p.waitForTimeout(2000);
  await p.screenshot({ path: '/private/var/folders/sm/6395bsm1247byfyxkc2lpwn80000gn/T/opencode/lib-card.png' });
  console.log(JSON.stringify(errors));
  await b.close();
})();

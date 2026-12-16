const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('http://localhost:8081/');
  await page.waitForTimeout(3000);
  console.log('regs', await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length));
  const reg = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    return { scope: r.scope, active: !!r.active };
  });
  console.log('sw', JSON.stringify(reg));
  const manifest = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  console.log('manifest', manifest.name, manifest.display, manifest.icons.length);
  await page.reload();
  await page.waitForTimeout(1500);
  console.log('controlled', await page.evaluate(() => !!navigator.serviceWorker.controller));
  const cached = await page.evaluate(async () => {
    const out = {};
    for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname);
    return out;
  });
  console.log('caches', JSON.stringify(cached).slice(0, 600));
  await context.setOffline(true);
  await page.reload();
  await page.waitForTimeout(3000);
  console.log('offline text:', (await page.locator('body').innerText()).slice(0, 200).replace(/\n/g, ' | '));
  await page.screenshot({ path: 'e2e/out/6-offline.png' });
  console.log('errors', errors.slice(0, 5));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

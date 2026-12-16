const { chromium } = require('playwright');
const logs = [];
const shot = (page, name) => page.screenshot({ path: `e2e/out/${name}.png` });
async function longPress(page, locator, ms = 800) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

  const dialogs = [];
  page.on('console', (m) => (m.type() === 'error' || m.text().startsWith('DBG')) && logs.push(m.text()));
  page.on('pageerror', (e) => logs.push('pageerror ' + e.message));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await page.goto('http://localhost:8081/');
  await page.getByText('Development sign-in').waitFor({ timeout: 20000 });
  await page.getByLabel('Demo user name').fill('p3-' + Date.now().toString(36));
  await page.getByText('Sign in as demo user').click();
  await page.getByText('Mountains').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1000);
  const cells = page.getByRole('button', { name: /^(Planned post|Post)/ });
  console.log('cells', await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))));

  // Long press on the imported post → menu → pin.
  await longPress(page, cells.last());
  await page.getByText('Pin to grid').waitFor({ timeout: 5000 });
  await shot(page, 'p3-1-menu');
  await page.getByText('Pin to grid').click();
  await page.waitForTimeout(1500);
  await shot(page, 'p3-1b-pinned');
  console.log('after pin', await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))));

  // Reorder: drag the 2nd movable post onto the 3rd.
  await longPress(page, cells.nth(1));
  await page.getByText('Reorder grid').click();
  await page.getByRole('button', { name: 'Move earlier' }).waitFor({ timeout: 5000 });
  const rcells = page.getByRole('button', { name: /of \d+/ });
  const a = await rcells.nth(1).boundingBox();
  const b = await rcells.nth(2).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(a.x + a.width / 2 + ((b.x - a.x) * i) / 10, a.y + a.height / 2 + ((b.y - a.y) * i) / 10);
    await page.waitForTimeout(30);
  }
  await shot(page, 'p3-2-dragging');
  await page.mouse.up();
  await page.waitForTimeout(300);
  await shot(page, 'p3-3-dropped');
  await page.getByText('Done', { exact: true }).click();
  await page.waitForTimeout(2500);
  console.log('dialogs', JSON.stringify(dialogs));
  await shot(page, 'p3-4-after-reorder');
  console.log('after reorder', await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))));

  // Settings → Calendar, Highlights, Archive.
  await page.getByLabel('Menu').click().catch(async () => page.getByRole('button', { name: /menu/i }).first().click());
  await page.getByRole('heading', { name: 'PLAN' }).waitFor({ timeout: 5000 });
  await shot(page, 'p3-5-settings');
  await page.getByText('Calendar', { exact: true }).click();
  await page.waitForTimeout(1000);
  await shot(page, 'p3-6-calendar');
  await page.getByLabel('Back').last().click();
  await page.getByText('Highlights', { exact: true }).click();
  await page.getByText('New highlight').click();
  await page.getByLabel('Highlight title').last().fill('Travel');
  await page.getByText('Save', { exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByLabel('Back').last().click();
  await page.getByText('Travel').waitFor({ timeout: 5000 });
  await shot(page, 'p3-7-highlights');

  // Archive a post via the menu, then restore it from Settings > Archive.
  await longPress(page, cells.nth(1));
  await page.getByText('Archive', { exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /menu/i }).first().click();
  await page.getByText('Archive (1)').click();
  await shot(page, 'p3-8-archive');
  await page.getByText('Restore').click();
  await page.waitForTimeout(1500);
  console.log('archive after restore:', await page.getByText('No archived posts.').count());
  console.log('errors:', JSON.stringify(logs, null, 1));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message, JSON.stringify(logs)); process.exit(1); });

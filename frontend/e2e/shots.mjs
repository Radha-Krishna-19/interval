// Takes a picture of every screen: node shots.mjs <folder> [landing|student|staff] [dark]
// Needs the app on localhost:8000 with demo data. Reports overflow and console errors.
import { chromium } from '@playwright/test';

const [out, want = '', scheme = 'light'] = process.argv.slice(2);
const B = 'http://localhost:8000';
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome' });
const SIZES = {
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  tablet: { viewport: { width: 1024, height: 768 } },
  desk: { viewport: { width: 1440, height: 900 } },
};
const say = (...a) => process.stdout.write(`${a.join(' ')}\n`);

async function open(size, email) {
  const context = await browser.newContext({ ...SIZES[size], colorScheme: scheme });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) say('CONSOLE', page.url(), m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => say('PAGEERROR', page.url(), e.message.slice(0, 300)));
  if (email) {
    await page.goto(`${B}/login`);
    await page.fill('input[name=email]', email);
    await page.fill('input[name=password]', 'demo-canteen-123');
    await page.click('button[type=submit]');
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  }
  return page;
}
async function snap(page, name, fullPage = true) {
  await page.waitForTimeout(1300);
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (extra > 1) say('OVERFLOW', name, extra);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage });
}

if (!want || want === 'landing')
  for (const size of ['phone', 'desk']) {
    const page = await open(size);
    await page.goto(`${B}/`);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/landing-${size}-opening.png` });
    await snap(page, `landing-${size}-top`, false);
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 720);
      await page.waitForTimeout(450);
      await page.screenshot({ path: `${out}/landing-${size}-${i}.png` });
    }
    await page.goto(`${B}/login`);
    await snap(page, `login-${size}`, false);
  }

if (!want || want === 'student')
  for (const size of ['phone', 'desk']) {
    const page = await open(size, 'student@demo.example.com');
    await page.waitForSelector('.tile');
    await snap(page, `menu-${size}`, size === 'phone');
    await page.locator('.tile .add').nth(1).click();
    await page.waitForTimeout(260);
    await page.screenshot({ path: `${out}/fly-${size}.png` });
    await page.waitForTimeout(700);
    await page.locator('.tile-open').nth(1).click();
    await snap(page, `details-${size}`, false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.goto(`${B}/plate`);
    await page.waitForTimeout(1200);
    await snap(page, `plate-${size}`);
    await page.goto(`${B}/orders`);
    await snap(page, `orders-${size}`, false);
    await page.goto(`${B}/me`);
    await snap(page, `me-${size}`);
  }

if (!want || want === 'staff') {
  for (const size of ['tablet', 'phone', 'desk']) {
    const page = await open(size, 'manager.sopanam@demo.example.com');
    for (const path of [
      'kitchen',
      'kitchen/stock',
      'manage/sales',
      'manage/growth',
      'manage/menu',
      'manage/canteen',
      'manage/people',
    ]) {
      await page.goto(`${B}/${path}`);
      await snap(page, `${path.replace('/', '-')}-${size}`);
    }
  }
  const page = await open('desk');
  await page.goto(`${B}/wall/sopanam`);
  await snap(page, 'wall', false);
}
await browser.close();

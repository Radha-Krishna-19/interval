// Records the demo clip's frames: node e2e/clip.mjs <folder>
// Then: python ../backend/scripts/make_gif.py <folder> ../docs/demo.gif
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const B = process.env.BASE ?? 'http://localhost:8000';
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome' });
const signIn = async (email, options) => {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto(`${B}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', 'demo-canteen-123');
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  return page;
};
const crew = await signIn('crew.sopanam@demo.example.com', {});
const me = await signIn('student@demo.example.com', {
  viewport: { width: 390, height: 760 },
  isMobile: true,
  hasTouch: true,
});
await me.goto(`${B}/menu/sopanam`);
await me.waitForTimeout(1200);
const cdp = await me.context().newCDPSession(me);
let n = 0;
cdp.on('Page.screencastFrame', async (f) => {
  const ms = Math.round(f.metadata.timestamp * 1000);
  writeFileSync(`${out}/${String(n++).padStart(4, '0')}-${ms}.jpg`, Buffer.from(f.data, 'base64'));
  await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', {
  format: 'jpeg',
  quality: 82,
  maxWidth: 390,
  maxHeight: 760,
});
await me.getByRole('button', { name: 'Add Masala Dosa' }).last().click();
await me.waitForTimeout(1300);
await me.getByRole('link', { name: /Pick a time/ }).click();
await me.waitForTimeout(1200);
await me.getByRole('button', { name: 'Add Filter Coffee' }).click();
await me.waitForTimeout(900);
await me.locator('.wheel').scrollIntoViewIfNeeded();
await me.locator('.wheel-box').evaluate((el) => el.scrollBy({ top: 320, behavior: 'smooth' }));
await me.waitForTimeout(1300);
await me.getByRole('button', { name: 'Place order' }).click();
await me.waitForURL(/orders\/order_/);
await me.waitForTimeout(1400);
await crew.goto(`${B}/kitchen`);
await crew.getByRole('button', { name: 'Start cooking' }).last().click();
await me.waitForTimeout(900);
await crew.getByRole('button', { name: 'Mark ready' }).last().click();
await me.waitForTimeout(1700);
await me.locator('.token.flips').click();
await me.waitForTimeout(1600);
const code = (await me.locator('.rear .sr').textContent()).replaceAll(' ', '');
await crew
  .getByRole('button', { name: /Hand over/ })
  .last()
  .click();
await crew.waitForTimeout(400);
await crew.keyboard.type(code);
await me.waitForTimeout(1900);
await browser.close();

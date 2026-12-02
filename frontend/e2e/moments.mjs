// Pictures of the ticket's big moments, in order: node e2e/moments.mjs <folder> [dark]
import { chromium } from '@playwright/test';

const [out, scheme = 'light'] = process.argv.slice(2);
const B = process.env.BASE ?? 'http://localhost:8000';
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome' });
async function open(email, options) {
  const page = await (await browser.newContext({ ...options, colorScheme: scheme })).newPage();
  await page.goto(`${B}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', 'demo-canteen-123');
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  return page;
}
const me = await open('student@demo.example.com', {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
let n = 0;
const snap = async (page, wait, name) => {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/m${String(++n).padStart(2, '0')}-${name}.png` });
};
await me.goto(`${B}/menu/sopanam`);
for (const d of ['Masala Dosa', 'Filter Coffee'])
  await me
    .getByRole('button', { name: `Add ${d}` })
    .last()
    .click();
await snap(me, 900, 'menu');
await me.goto(`${B}/plate`);
await snap(me, 1500, 'plate');
await me.getByRole('button', { name: /^Pay ₹/ }).click();
await me.waitForURL(/orders\/order_/);
await snap(me, 900, 'pay');
await me
  .locator('.pay-sheet')
  .getByRole('button', { name: /^Pay ₹/ })
  .click();
await snap(me, 1500, 'placed');
const crew = await open('crew.sopanam@demo.example.com', {
  viewport: { width: 1180, height: 820 },
});
await crew.locator('.ticket').first().waitFor();
await snap(crew, 600, 'board');
await crew.getByRole('button', { name: 'Start cooking' }).last().click();
await crew.waitForTimeout(700);
await crew.getByRole('button', { name: 'Mark ready' }).last().click();
for (let i = 0; i < 4; i++) await snap(me, 170, 'flood');
await snap(me, 1000, 'ready');
await me.locator('.token.flips').click();
for (let i = 0; i < 3; i++) await snap(me, 190, 'flip');
await snap(me, 900, 'code');
const code = (await me.locator('.rear .sr').textContent()).replaceAll(' ', '');
await crew
  .getByRole('button', { name: /Hand over/ })
  .last()
  .click();
await snap(crew, 700, 'pad');
await crew.keyboard.type(code);
for (let i = 0; i < 3; i++) await snap(me, 150, 'stamp');
await snap(me, 900, 'eaten');
await browser.close();

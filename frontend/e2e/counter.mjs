// Pictures of the 3D counter on the running app: node counter.mjs <folder> [phone|desk]
import { chromium } from '@playwright/test';

const [out, size = 'phone'] = process.argv.slice(2);
const B = 'http://localhost:8000';
const say = (...a) => process.stdout.write(`${a.join(' ')}\n`);
const browser = await chromium.launch({
  channel: process.env.CHANNEL ?? 'chrome',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const SIZES = {
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  },
  desk: { viewport: { width: 1440, height: 810 } },
};
async function signIn(email, options) {
  const page = await (await browser.newContext(options)).newPage();
  page.on(
    'console',
    (m) => ['error', 'warning'].includes(m.type()) && say('CONSOLE', m.text().slice(0, 300)),
  );
  page.on('pageerror', (e) => say('PAGEERROR', e.message.slice(0, 300)));
  await page.goto(`${B}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', 'demo-canteen-123');
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  return page;
}
const me = await signIn('student@demo.example.com', SIZES[size]);
const snap = (n) => me.screenshot({ path: `${out}/${size}-${n}.png` });
const wait = (ms) => me.waitForTimeout(ms);
await me.goto(`${B}/counter/sopanam`);
await me.waitForSelector('.walk canvas');
await me.waitForSelector('.walk-wait', { state: 'detached' });
await wait(350);
await snap('01-lids');
await wait(2500);
await snap('02-counter');
await me.getByRole('button', { name: /^Add Masala/ }).press('Enter');
await wait(350);
await me.getByRole('button', { name: /^Add Idli/ }).press('Enter');
await wait(350);
await me.getByRole('button', { name: /^Add Filter/ }).press('Enter');
await wait(350);
await me.getByRole('button', { name: /^Add Pongal/ }).press('Enter');
await wait(2500);
await snap('03-tray');
await me.evaluate(() => {
  const s = document.querySelector('.walk-scroll');
  s.scrollTop = s.scrollHeight * 0.45;
});
await wait(1800);
await snap('04-along');
await me.getByRole('button', { name: 'To the token window' }).click();
await wait(2600);
await snap('05-window');
await me.getByRole('button', { name: 'Send the tray' }).click();
await wait(700);
await snap('06-genie');
await wait(1500);
await snap('07-token');
await me.waitForURL(/\/orders\/order_/);
await wait(3000);
await snap('08-order');
const id = me.url().split('/').pop();
const token = /Token (\d+)/.exec(await me.locator('.coin').getAttribute('aria-label'))[1];
const cook = await signIn('crew.sopanam@demo.example.com', {
  viewport: { width: 1024, height: 768 },
});
const ticket = cook.locator('.ticket', {
  has: cook.locator('strong', { hasText: new RegExp(`^${token}$`) }),
});
await ticket.getByRole('button', { name: 'Start cooking' }).click();
await wait(2500);
await snap('09-cooking');
await ticket.getByRole('button', { name: 'Mark ready' }).click();
await wait(4500);
await snap('10-ready');
say('HTML', (await me.locator('.token-wrap').innerHTML()).slice(0, 300));
await me.locator('.coin-key').click();
await wait(2500);
await snap('11-code');
const code = (await (await me.request.get(`${B}/api/orders/${id}`)).json()).order.pickup_code;
const done = await cook.request.post(`${B}/api/orders/${id}/collect`, {
  data: { code },
  headers: { origin: B },
});
say('collect', done.status());
await wait(900);
await snap('12-dust');
await wait(2600);
await snap('13-eaten');
await browser.close();

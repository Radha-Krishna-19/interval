// Pictures of the prototype at each moment: node proto.mjs <folder> [phone|desk]
import { chromium } from '@playwright/test';
const [out, size = 'phone'] = process.argv.slice(2);
const say = (...a) => process.stdout.write(`${a.join(' ')}\n`);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext(size === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 810 } });
const page = await ctx.newPage();
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && say('CONSOLE', m.text().slice(0, 600)));
page.on('pageerror', (e) => say('PAGEERROR', e.message.slice(0, 600)));
const snap = (n) => page.screenshot({ path: `${out}/${size}-${n}.png` });
const wait = (ms) => page.waitForTimeout(ms);
await page.goto('http://localhost:5180/');
await page.waitForFunction(() => window.proto, null, { timeout: 30000 });
say('GPU', await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL); }));
await wait(300); await snap('01-rush'); await wait(700); await snap('02-rush'); await wait(400); await snap('03-rush');
await page.waitForFunction(() => window.proto.mode === 'fog');
await wait(900); await snap('04-fog'); await wait(1400); await snap('05-fog');
const w = size === 'phone' ? 390 : 1440, h = size === 'phone' ? 844 : 810;
for (let i = 0; i <= 26; i++) await page.evaluate(([x, y]) => dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y })), [w * (0.12 + i * 0.029), h * (0.45 + Math.sin(i / 3) * 0.16)]);
await wait(500); await snap('06-wipe');
await page.evaluate(() => window.proto.mode === 'fog' && window.proto.toCounter()); await wait(1500); await snap('07-counter');
await page.evaluate(() => { const p = window.proto; p.add(p.spots[0]); }); await wait(380); await snap('08-throw'); await wait(900);
for (const i of [5, 6, 2, 10, 9]) { await page.evaluate((k) => { const p = window.proto; p.add(p.spots[k]); }, i); await wait(250); }
await wait(1200); await snap('09-tray');
for (const [n, f] of [['10', 0.2], ['11', 0.4], ['12', 0.55], ['13', 0.75], ['14', 1]]) { await page.evaluate((k) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * k), f); await wait(1300); await snap(`${n}-along`); }
say('FPS', await page.evaluate(() => [window.proto.fps, window.proto.dpr].join(' at ')));
await page.evaluate(() => document.getElementById('order').click()); await wait(2200); await snap('15-window');
await page.evaluate(() => document.getElementById('pay').click()); await wait(520); await snap('16-genie'); await wait(120); await snap('17-genie'); await wait(900); await snap('18-token'); await wait(3500); await snap('19-token');
await page.evaluate(() => document.getElementById('collect').click()); await wait(500); await snap('20-dust'); await wait(400); await snap('21-dust');
say('FPS', await page.evaluate(() => [window.proto.fps, window.proto.dpr].join(' at ')));
await browser.close();

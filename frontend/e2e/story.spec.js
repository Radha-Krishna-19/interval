import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PASSWORD = 'demo-canteen-123';
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const TABLET = { viewport: { width: 1024, height: 768 } };

async function signIn(browser, email, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.problems = problems;
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname !== '/login');
  return page;
}

const student = (b, o = PHONE) => signIn(b, 'student@demo.example.com', o);
const crew = (b) => signIn(b, 'crew.sopanam@demo.example.com', TABLET);

async function accessible(page) {
  await page.locator('h1:not(.sr)').first().waitFor();
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .map((a) => a.effect.getTiming().iterations === Infinity || a.finished.catch(() => {})),
    ),
  );
  const found = await new AxeBuilder({ page }).analyze();
  expect(
    found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([]);
}

async function order(page, dishes = ['Masala Dosa']) {
  await page.goto('/menu/sopanam');
  for (const d of dishes)
    await page
      .getByRole('button', { name: `Add ${d}` })
      .last()
      .click();
  await page.getByRole('link', { name: /Pick a time/ }).click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.waitForURL(/\/orders\/order_/);
}

test('one lunch: menu to empty plate, live on both screens', async ({ browser }) => {
  const me = await student(browser);
  await me.goto('/menu/sopanam');
  await me.getByRole('button', { name: 'Add Masala Dosa' }).last().click();
  await expect(me.locator('.platebar')).toContainText('1 dish');
  await me.getByRole('link', { name: /Pick a time/ }).click();

  // "people also order", and the combo takes itself off
  await expect(me.getByText(/of people who order Masala Dosa add this/)).toBeVisible();
  await me.getByRole('button', { name: 'Add Filter Coffee' }).click();
  await expect(me.getByText('Dosa and coffee')).toBeVisible();
  await expect(me.locator('.bill-total')).toContainText('₹55'); // 45 + 15 - 5
  await expect(me.getByText(/You save/)).toContainText('₹5');
  await accessible(me);
  await me.getByRole('button', { name: 'Place order' }).click();
  await me.waitForURL(/\/orders\/order_/);
  await expect(me.locator('.track .now')).toContainText('Received');
  const token = (await me.locator('.token strong').first().textContent()).trim();

  const cook = await crew(browser);
  const ticket = cook.locator('.ticket', {
    has: cook.locator('strong', { hasText: new RegExp(`^${token}$`) }),
  });
  await ticket.getByRole('button', { name: 'Start cooking' }).click();
  await expect(me.locator('.track .now')).toContainText('Cooking'); // nobody reloaded
  await cook.getByRole('button', { name: 'Undo' }).click();
  await expect(me.locator('.track .now')).toContainText('Received');
  await ticket.getByRole('button', { name: 'Start cooking' }).click();
  await ticket.getByRole('button', { name: 'Mark ready' }).click();

  await expect(me.getByRole('heading', { name: 'Come and get it' })).toBeVisible();
  const flip = me.getByRole('button', { name: /Tap for code/ });
  await flip.click();
  const code = (await me.locator('.rear .sr').textContent()).replaceAll(' ', '');
  expect(code).toHaveLength(6);
  await accessible(me);

  const wall = await (await browser.newContext()).newPage();
  await wall.goto('/wall/sopanam');
  await expect(wall.locator('.wall-ready li', { hasText: new RegExp(`^${token}$`) })).toBeVisible();

  await ticket.getByRole('button', { name: /Hand over/ }).click();
  await accessible(cook);
  await cook.keyboard.type(code === '000000' ? '111111' : '000000');
  await expect(cook.getByText('That code is not right')).toBeVisible();
  for (const d of code)
    await cook.locator('.keys').getByRole('button', { name: d, exact: true }).click();
  await expect(me.getByRole('heading', { name: 'Enjoy your meal' })).toBeVisible();
  await expect(me.locator('.stamp')).toBeVisible();

  await me.locator('.rate').first().locator('label').nth(4).click();
  await me.getByRole('button', { name: 'Send rating' }).click();
  await expect(me.getByText('Thanks for rating')).toBeVisible();
  await me.getByRole('button', { name: 'Order this again' }).click();
  await expect(me.locator('.lines li')).toHaveCount(2);
  expect(me.problems).toEqual([]);
  expect(cook.problems.filter((p) => !p.includes('400'))).toEqual([]); // the wrong code on purpose
});

test('losing the reply never orders twice', async ({ browser }) => {
  const me = await student(browser);
  await me.goto('/orders');
  await me.getByRole('heading', { name: 'Earlier' }).waitFor();
  const before = await me.locator('.token').count();
  await me.goto('/menu/sopanam');
  await me.getByRole('button', { name: 'Add Upma' }).last().click();
  await me.getByRole('link', { name: /Pick a time/ }).click();
  await me.getByRole('button', { name: 'Place order' }).waitFor();
  let dropped = false;
  await me.route('**/orders/checkout', async (route) => {
    if (dropped) return route.continue();
    dropped = true;
    await route.fetch(); // the server DID take the order...
    await route.abort(); // ...but the answer never reached the phone
  });
  await me.getByRole('button', { name: 'Place order' }).click();
  await expect(me.getByText("Can't reach the server")).toBeVisible();
  await me.getByRole('button', { name: 'Place order' }).click();
  await me.waitForURL(/\/orders\/order_/);
  await me.goto('/orders');
  await expect(me.locator('.token')).toHaveCount(before + 1);
  await me.locator('.token-link').first().click();
  await me.getByRole('button', { name: 'Cancel order' }).click();
  await me.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(me.getByRole('heading', { name: /You cancelled/ })).toBeVisible();
});

test('breaks and allergies shape the app', async ({ browser }) => {
  const me = await student(browser);
  await me.goto('/me');
  await me.getByLabel('From').fill('00:05');
  await me.getByLabel('To').fill('23:50');
  for (const d of ['Sat', 'Sun'])
    await me.locator('#breaks').getByRole('button', { name: d, exact: true }).click();
  await me.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(me.locator('.break-tag')).toHaveCount(7);
  await me.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(me.getByText(/overlaps/)).toBeVisible();
  await me.getByRole('button', { name: 'dairy' }).click();
  await expect(me.getByRole('button', { name: 'dairy' })).toHaveAttribute('aria-pressed', 'true');
  await accessible(me);

  await me.goto('/menu/sopanam');
  await expect(me.locator('.strip')).toContainText('Interval');
  await expect(me.getByRole('button', { name: 'Add Filter Coffee' })).toHaveCount(0);
  await me.getByRole('button', { name: /hidden by your food choices/ }).click();
  await me.getByRole('button', { name: 'Add Filter Coffee' }).first().click();
  await accessible(me);
  await me.getByRole('link', { name: /Pick a time/ }).click();
  await expect(me.getByText('Filter Coffee contains dairy')).toBeVisible();
  await me.getByRole('button', { name: 'Place order' }).click();
  await expect(me.getByRole('button', { name: 'Order it anyway' })).toBeVisible();
  await me.getByRole('button', { name: 'Go back' }).click();

  await me.goto('/me');
  await me.getByRole('button', { name: 'dairy' }).click();
  await expect(me.getByRole('button', { name: 'dairy' })).toHaveAttribute('aria-pressed', 'false');
});

test('manager: a combo from an idea, a new dish, and no way into admin pages', async ({
  browser,
}) => {
  const boss = await signIn(browser, 'manager.samudra@demo.example.com', TABLET);
  await boss.goto('/manage/growth');
  await accessible(boss);
  await boss.getByRole('button', { name: 'Make a combo' }).first().click();
  await boss.getByRole('button', { name: 'Start selling it' }).click();
  await expect(boss.getByText('Combo is live')).toBeVisible();

  await boss.goto('/manage/menu');
  await boss.getByRole('button', { name: 'Add a dish' }).click();
  await boss.getByLabel('Name').fill('Lemon Rice');
  await boss.getByLabel('Section').fill('Meals');
  await boss.getByLabel('Price').fill('45');
  await accessible(boss);
  await boss.getByRole('button', { name: 'Add to menu' }).click();
  await expect(boss.getByText('Lemon Rice is on the menu')).toBeVisible();

  for (const path of ['sales', 'canteen', 'people', 'menu']) {
    await boss.goto(`/manage/${path}`);
    await boss.locator('h1:not(.sr)').waitFor();
    await boss.waitForTimeout(600);
    await accessible(boss);
  }
  expect(boss.problems).toEqual([]);
});

test('staff screens are closed to students, and signing out really does it', async ({
  browser,
}) => {
  const me = await student(browser);
  await me.goto('/manage/sales');
  await expect(me).toHaveURL(/\/menu/);
  const copied = await me.context().cookies();
  await me.goto('/me');
  await me.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(me).toHaveURL(/\/login/);
  const thief = await browser.newContext();
  await thief.addCookies(copied);
  expect((await thief.request.get('http://localhost:8123/api/auth/me')).status()).toBe(401);
});

test('a 15-minute-old login renews itself without the student noticing', async ({ browser }) => {
  const me = await student(browser);
  await me.context().clearCookies({ name: 'iv_access' });
  await me.goto('/orders');
  await expect(me.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
  await expect(me).toHaveURL(/\/orders/);
});

for (const scheme of ['light', 'dark'])
  test(`public pages are accessible and fit every screen (${scheme})`, async ({ browser }) => {
    for (const options of [PHONE, TABLET, { viewport: { width: 1440, height: 900 } }]) {
      const page = await (
        await browser.newContext({ ...options, colorScheme: scheme, reducedMotion: 'reduce' })
      ).newPage();
      for (const path of ['/', '/login', '/register', '/nowhere']) {
        await page.goto(path);
        await page.locator('h1, h2').first().waitFor();
        await accessible(page);
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(extra, `${path} is too wide`).toBeLessThanOrEqual(1);
      }
    }
  });

test('dark student and kitchen screens are accessible', async ({ browser }) => {
  const me = await student(browser, { ...PHONE, colorScheme: 'dark' });
  await order(me, ['Idli (2 pcs)']);
  await accessible(me);
  for (const path of ['/menu/sopanam', '/orders', '/me']) {
    await me.goto(path);
    await me.waitForTimeout(800);
    await accessible(me);
  }
});

test('no request leaves for another company, and scripts obey the security policy', async ({
  browser,
}) => {
  const page = await (await browser.newContext()).newPage();
  const outside = [];
  page.on('request', (r) => {
    if (!/^(http|ws):\/\/localhost:8123|^data:|^blob:/.test(r.url())) outside.push(r.url());
  });
  const blocked = [];
  page.on('console', (m) => /Content Security Policy/i.test(m.text()) && blocked.push(m.text()));
  await page.goto('/');
  await page.waitForTimeout(1500);
  expect([outside, blocked]).toEqual([[], []]);
});

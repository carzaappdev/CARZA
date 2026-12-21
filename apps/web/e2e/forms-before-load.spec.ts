import { expect, test, type Page } from '@playwright/test';
import { businessLogIn } from './helpers';

// Until a page's JavaScript has loaded, a form is sent the browser's own way. Sent as a GET, what was
// typed goes into the page's address, and from there into the browser's history and the server's
// logs: a password too (found by the security review of 2026-12-21). Every form says how it is sent
// (a lint rule checks), and a form with anything typed in it is sent as a POST, which keeps it out.
test.use({ javaScriptEnabled: false });

/** Sends a form the browser's own way (`submit` presses its button): a POST, nothing typed in the address. */
async function expectSentPrivately(page: Page, submit: () => Promise<void>, typed: string[]) {
  const sent = page.waitForRequest(
    (r) => r.isNavigationRequest() && r.frame() === page.mainFrame(),
  );
  await submit();
  const request = await sent;
  expect(request.method()).toBe('POST');
  for (const text of typed) expect(request.url()).not.toContain(text);
}

const PAGES = [
  '/sign-in',
  '/sign-up',
  '/reset-password',
  '/dealer/login',
  '/service-shop/login',
  '/parts-shop/login',
  '/dealer/join',
  '/service-shop/join',
  '/parts-shop/join',
];

for (const path of PAGES) {
  test(`${path}: a form sent before the page has loaded keeps what was typed out of the address`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
    const response = await page.goto(path);
    test.skip(response?.status() === 404, 'Not in this build.');
    const form = page.locator('form').filter({ has: page.locator('input[name="email"]') });
    await form.locator('input[name="email"]').fill('nobody@example.test');
    const passwords = form.locator('input[type="password"]');
    for (let i = 0; i < (await passwords.count()); i++)
      await passwords.nth(i).fill('not-a-real-password');

    await expectSentPrivately(page, () => form.locator('button[type="submit"]').click(), [
      'not-a-real-password',
      'nobody',
    ]);
  });
}

test.describe('signed in', () => {
  // These pages come in behind a loading screen, which the browser's own small scripts swap for the
  // page. So JavaScript stays on here, and only the app's scripts are held back, as on a slow phone.
  test.use({ javaScriptEnabled: true });

  test('the dealership settings: a form sent before the page has loaded keeps what was typed out of the address', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
    const front = await page.request.get('/dealer/login');
    test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
    await businessLogIn(page, '/dealer', 'lakeside-owner@carza.test');
    await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
      timeout: 20_000,
    });
    const settings = `${new URL(page.url()).pathname}/settings`;

    await page.route(/\/_next\/static\/.+\.js(\?|$)/, (route) => route.abort());
    await page.goto(settings);
    await page.getByLabel('Business phone').fill('801-555-0199');
    await expectSentPrivately(
      page,
      () => page.getByRole('button', { name: 'Save Changes' }).click(),
      ['555-0199'],
    );
  });
});

import { expect, test } from '@playwright/test';

// Until a page's JavaScript has loaded, a form is sent the browser's own way. Sent as a GET, what was
// typed goes into the page's address, and from there into the browser's history and the server's
// logs: a password too (found by the security review of 2026-12-21). The forms that take a password,
// and the one that asks for an email to reset it, are sent as a POST, which keeps them out of it.
test.use({ javaScriptEnabled: false });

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

    const sent = page.waitForRequest(
      (r) => r.isNavigationRequest() && r.frame() === page.mainFrame(),
    );
    await form.locator('button[type="submit"]').click();
    const request = await sent;
    expect(request.method()).toBe('POST');
    expect(request.url()).not.toContain('not-a-real-password');
    expect(request.url()).not.toContain('nobody');
  });
}

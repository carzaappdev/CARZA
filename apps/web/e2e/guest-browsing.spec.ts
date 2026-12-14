import { expect, test } from '@playwright/test';

// The Marketplace (Cars, Parts, Services) and News are open to people without a Carza account (Mahdy,
// 2026-12-14). They get in from the first welcome screen, look around, and are asked to sign in only
// when they want something that needs an account.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

test('a visitor without an account gets from the first screen into the Marketplace and News', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  const tabs = page.getByRole('navigation', { name: 'Main' }).last();
  const sections = page.getByRole('navigation', { name: 'Marketplace' });
  const askedToSignIn = (next: string) =>
    expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${encodeURIComponent(next)}`));

  // --- The first screen: sign in, join, or look first.
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Join Carza' })).toBeVisible();
  await page.getByRole('link', { name: 'Browse without an account' }).click();

  // --- Marketplace → Cars: the cars for sale, and each one opens.
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('heading', { name: 'Cars for sale', level: 1 })).toBeVisible();
  await expect(sections.getByRole('link')).toHaveText(['Cars', 'Parts', 'Services']);
  const cars = page.getByRole('main').locator('a[href^="/listings/"]');
  await expect(cars.first()).toBeVisible();
  await cars.first().click();
  await expect(page).toHaveURL(/\/listings\/[0-9a-f-]{36}$/);
  const car = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Writing to the dealer takes an account: the button is there, and leads to sign-in and back.
  await page.getByRole('link', { name: 'Message dealer' }).first().click();
  await askedToSignIn(car);

  // --- Parts, then Services and a shop's own page.
  await page.goto('/search');
  await sections.getByRole('link', { name: 'Parts' }).click();
  await expect(page).toHaveURL(/\/parts$/);
  await expect(page.getByRole('heading', { name: 'Parts', level: 1 })).toBeAttached();
  await sections.getByRole('link', { name: 'Services' }).click();
  await expect(page).toHaveURL(/\/parts\/services$/);
  await page
    .getByRole('link', { name: /Apex Detailing/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/parts\/services\/shop\/apex-detailing$/);
  await expect(page.getByRole('heading', { name: 'Apex Detailing', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Message shop' }).click();
  await askedToSignIn('/parts/services/shop/apex-detailing');

  // --- News, from the bottom bar.
  await page.goto('/search');
  await tabs.getByRole('link', { name: 'News' }).click();
  await expect(page).toHaveURL(/\/news$/);
  await expect(page.getByText('Updates from the Carza team.')).toBeVisible();

  // --- What is the members' own asks for an account; nothing is half open.
  await tabs.getByRole('link', { name: 'My Garage' }).click();
  await askedToSignIn('/account/garage');
  await page.goto('/news');
  await tabs.getByRole('link', { name: 'Community' }).click();
  await expect(page.getByRole('link', { name: 'Join Carza' })).toBeVisible();
  // And the way back in is still on that screen.
  await expect(page.getByRole('link', { name: 'Browse without an account' })).toBeVisible();
});

test('the way in for visitors fits the first screen on the smallest phones', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/');
    const browse = page.getByRole('link', { name: 'Browse without an account' });
    await expect(browse).toBeVisible();
    // Nothing spills sideways, the link is a comfortable target, and it sits between the two
    // buttons and the business logins without touching either.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      `sideways at ${size.width}px`,
    ).toBeLessThanOrEqual(1);
    const [join, link, doors] = await Promise.all([
      page.getByRole('link', { name: 'Join Carza' }).boundingBox(),
      browse.boundingBox(),
      page.getByRole('navigation', { name: 'Business logins' }).boundingBox(),
    ]);
    if (!join || !link || !doors) throw new Error('The first screen is missing a part.');
    expect(link.height, `height at ${size.width}px`).toBeGreaterThanOrEqual(44);
    expect(link.y, `below the buttons at ${size.width}px`).toBeGreaterThanOrEqual(
      join.y + join.height,
    );
    expect(doors.y, `above the business logins at ${size.width}px`).toBeGreaterThanOrEqual(
      link.y + link.height,
    );
  }
});

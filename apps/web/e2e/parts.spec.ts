import { expect, test, type Page } from '@playwright/test';

// Parts & Services is part of the five-tab development build (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1).
// The launch build hides the route, so this spec skips itself there.
const PASSWORD = 'password1234';

// Enough cars that the vehicle buttons can't share one row of a phone. The trim and the nickname have no
// spaces, so they only stay inside the card by breaking mid-word.
const CARS = [
  { year: '2019', make: 'Subaru', model: 'WRX', trim: 'LimitedPlatinumUltimateTouringEdition' },
  { year: '2021', make: 'Mazda', model: 'MX-5 Miata' },
  {
    year: '2020',
    make: 'Toyota',
    model: 'Tacoma',
    nickname: 'OverlanderThatGoesAbsolutelyEverywhere',
  },
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // First-run setup has different steps in each build; skip whatever is there.
  const composer = page.getByLabel('New post');
  const next = page.getByRole('button', { name: /^(Skip for now|Start exploring)$/ });
  await expect(composer.or(next).first()).toBeVisible();
  while (!(await composer.isVisible())) {
    await next.click();
    await expect(composer.or(next).first()).toBeVisible();
  }
}

/** Adds cars until the garage has `CARS.length`, so reruns start from the same state. */
async function fillGarage(page: Page) {
  await page.goto('/account/garage');
  const have = await page.locator('main a[href^="/garage/"]').count();
  for (const car of CARS.slice(have)) {
    await page.goto('/account/garage/new');
    await page.getByLabel('Year').selectOption(car.year);
    await page.getByLabel('Make').selectOption({ label: car.make });
    await page.getByLabel('Model').selectOption({ label: car.model });
    if (car.trim) await page.getByLabel('Trim').fill(car.trim);
    if (car.nickname) await page.getByLabel('Nickname').fill(car.nickname);
    await page.getByRole('button', { name: 'Add to garage' }).click();
    await expect(page).toHaveURL(/\/garage\/[0-9a-f-]{36}$/);
  }
}

test('the Selected Vehicle card wraps its vehicle buttons instead of scrolling sideways', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts & Services is switched off in the launch build.');
  test.slow(); // signs in, adds cars, then loads the screen at four widths

  await signIn(page, 'buyer3@carza.test');
  await fillGarage(page);

  const change = page.getByRole('navigation', { name: 'Change vehicle' });
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/parts');
    await expect(change.getByRole('link')).toHaveCount(CARS.length + 1);

    const layout = await change.evaluate((nav) => {
      const card = nav.closest('section');
      const edge = card?.getBoundingClientRect();
      // The vehicle name, its status line and every button.
      const text = [...(card?.querySelectorAll('p, a') ?? [])];
      const buttons = [...nav.querySelectorAll('a')];
      const page = document.documentElement;
      return {
        scrollsSideways: nav.scrollWidth > nav.clientWidth + 1,
        outsideCard: text.filter((el) => {
          const box = el.getBoundingClientRect();
          return !edge || box.left < edge.left || box.right > edge.right;
        }).length,
        textCutOff: text.filter((el) => el.scrollWidth > el.clientWidth + 1).length,
        rows: new Set(buttons.map((a) => Math.round(a.getBoundingClientRect().top))).size,
        pageScrollsSideways: page.scrollWidth > page.clientWidth + 1,
      };
    });
    expect(layout, `at ${width}px`).toMatchObject({
      scrollsSideways: false,
      outsideCard: 0,
      textCutOff: 0,
      pageScrollsSideways: false,
    });
    expect(layout.rows, `rows at ${width}px`).toBeGreaterThan(1);
  }

  // Choosing a vehicle still works, and leaves the Primary vehicle alone.
  await expect(page.getByText('Primary vehicle')).toBeVisible();
  await change.getByRole('link', { name: 'All vehicles' }).click();
  await expect(page).toHaveURL(/\/parts\?car=all$/);
  await expect(change.getByRole('link', { name: 'All vehicles' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await change.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/parts$/);
  await expect(page.getByText('Primary vehicle')).toBeVisible();
});

// My Garage and the car pages are in both builds, so this one runs in the launch build too.
test('long car names never make the garage scroll sideways', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  test.slow(); // signs in, adds cars, then loads each car's page

  await signIn(page, 'buyer3@carza.test');
  await fillGarage(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/account/garage');
  const cars = await page
    .locator('main a[href^="/garage/"]')
    .evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href') ?? ''))]);
  expect(cars.length).toBeGreaterThanOrEqual(CARS.length);

  for (const path of ['/account/garage', ...cars]) {
    await page.goto(path);
    const spill = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(spill, `${path} scrolls sideways at 320px`).toBeLessThanOrEqual(0);
  }
});

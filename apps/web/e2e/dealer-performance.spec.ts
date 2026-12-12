import { expect, test } from '@playwright/test';

// Performance is part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides
// it, so this spec skips itself there.
//
// It reads the sample dealership from the local seed (CARZA Demo Motors: four cars, the Ferrari sold
// on CARZA), whose numbers are known, and checks the screen reports exactly those: nothing rounded up,
// nothing invented.
const PASSWORD = 'password1234';

test('Performance reports what really happened, car by car', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));

  await page.goto('/dealer/login');
  await page.getByLabel('Business email').fill('demo-staff@carza.test');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  // The dashboard's own tiles come from the same counts.
  const tile = (label: string) => page.getByRole('listitem').filter({ hasText: label }).first();
  await expect(tile('Active listings')).toContainText('3');
  // Nobody has written in yet. (Offers on cars are switched off: no tile, no count, anywhere.)
  await expect(tile('Unread leads')).toContainText('0');
  await expect(page.getByText(/offer/i)).toHaveCount(0);
  await expect(tile('Total views')).toContainText('915');
  await expect(tile('Past sales')).toContainText('1');

  await page.getByRole('link', { name: /Performance/ }).click();
  await expect(page.getByRole('heading', { name: 'Performance', exact: true })).toBeVisible();
  await expect(tile('Total views')).toContainText('915');
  await expect(tile('Recorded sales')).toContainText('1');
  await expect(tile('CARZA sales')).toContainText('1');
  await expect(tile('External sales')).toContainText('0');
  await expect(page.getByText('Recorded sales value')).toBeVisible();
  await expect(page.getByText('$449,000')).toBeVisible();
  // The last 30 days' views are the same number on both tiles that show them.
  const recent = /([\d,]+) in the last 30 days/.exec(
    (await tile('Total views').textContent()) ?? '',
  )?.[1];
  expect(recent).toBeTruthy();
  await expect(tile('Views, 30 days')).toContainText(recent ?? 'no count found');
  await expect(page.getByText(/offer/i)).toHaveCount(0);

  // Rates come from the counts, with what they were worked out from beside them.
  const rates = page.locator('main dl').first();
  await expect(rates).toContainText('1 of 4 listed cars');
  await expect(rates).toContainText('25%');
  // Nobody has written in yet, so that is a zero, said plainly.
  await expect(rates).toContainText('0 inquiries from 915 views');

  // Views by Vehicle: most viewed first, each with its own count and what buyers did.
  const cars = page.locator('main section', { hasText: 'Views by Vehicle' }).getByRole('listitem');
  await expect(cars).toHaveCount(4);
  await expect(cars.nth(0)).toContainText('2024 Land Rover Range Rover SV P530');
  await expect(cars.nth(0)).toContainText('328');
  await expect(cars.nth(1)).toContainText('2023 Ferrari SF90 Stradale');
  await expect(cars.nth(1)).toContainText('246');
  await expect(cars.nth(1)).toContainText('Sold');
  await expect(cars.nth(3)).toContainText('154');
  await expect(page.getByText('Your own team’s visits aren’t counted.')).toBeVisible();

  // And it fits the narrowest phones.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Performance', exact: true })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

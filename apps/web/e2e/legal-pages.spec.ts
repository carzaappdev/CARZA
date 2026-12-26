import { expect, test } from '@playwright/test';

// The legal pages name the company as it is registered: "CARZA LLC for everything legal" (Mahdy,
// 2026-12-15). One constant feeds them all (components/legal/legal.ts).

test('the Terms and the Privacy Policy name CARZA LLC, a Utah company under Utah law', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));

  await page.goto('/terms');
  await expect(page.getByText(/a contract between you and CARZA LLC, a/)).toBeVisible();
  // The contact block, where notices are sent.
  await expect(page.locator('address').first()).toContainText('CARZA LLC');
  // Written one way only.
  await expect(page.getByText(/Carza LLC/)).toHaveCount(0);
  // The company's state, its law and its courts: "Needs to say Utah" (Mahdy, 2026-12-16).
  await expect(page.getByText(/CARZA LLC, a Utah limited liability company/)).toBeVisible();
  await expect(
    page.getByText(/governed by the laws of the State of Utah.*courts located in Utah,/),
  ).toBeVisible();
  await expect(page.getByText(/Colorado|Denver/)).toHaveCount(0);

  await page.goto('/privacy');
  await expect(page.getByText(/CARZA LLC \(“Carza”, “we”, “us”\) runs Carza/)).toBeVisible();
  await expect(page.getByText(/Carza LLC/)).toHaveCount(0);
});

test('the support page is open to everyone, with the way to write to Carza', async ({ page }) => {
  await page.goto('/guidelines');
  await page
    .getByRole('navigation', { name: 'Policies' })
    .getByRole('link', { name: 'Support' })
    .click();
  await expect(page.getByRole('heading', { name: 'Support', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').locator('a[href^="mailto:"]')).toBeVisible();
});

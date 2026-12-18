import { expect, test } from '@playwright/test';
import { toFeed } from './helpers';

// Preview builds only (Mahdy, 2026-12-18): "Continue as sample member" on the welcome screen signs a
// visitor in as the preview's sample account, with no password. CI sets PREVIEW_SAMPLE_MEMBER to
// buyer2 (Priya Shah), the account the seed marks as the sample. Where it isn't set, as on the live
// app, the button isn't there (env/schema.test.ts).
test('a preview signs a visitor in as its sample member in one tap', async ({ page }) => {
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  test.skip(!process.env.PREVIEW_SAMPLE_MEMBER, 'Only where the preview sample member is set.');
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue as sample member' }).click();
  await toFeed(page);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/u\/buyer2$/);
  await expect(page.getByText('Priya Shah').first()).toBeVisible();
});

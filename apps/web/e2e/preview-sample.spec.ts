import { expect, test } from '@playwright/test';
import { toFeed } from './helpers';

// Preview builds only (Mahdy, 2026-12-18): "Continue as sample member" on the welcome screen signs a
// visitor in as the preview's sample account, with no password. CI sets PREVIEW_SAMPLE_MEMBER to
// buyer2 (Priya Shah). Where it isn't set, as on the live app, the welcome screen has no such button.
test('a preview signs a visitor in as its sample member in one tap', async ({ page }) => {
  const sample = page.getByRole('button', { name: 'Continue as sample member' });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Join Carza' })).toBeVisible();
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  if (!process.env.PREVIEW_SAMPLE_MEMBER) {
    await expect(sample).toHaveCount(0);
    return;
  }

  await sample.click();
  await toFeed(page);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/u\//);
  await expect(page.getByText('Priya Shah').first()).toBeVisible();
});

import { test } from '@playwright/test';
import { memberSignIn, signOutFromMenu } from './helpers';

// A menu can be taller than the screen: on a small phone, or on any phone held sideways. It scrolls then,
// so that its last entry can be reached.
test('the whole account menu can be reached on a phone held sideways', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await page.setViewportSize({ width: 740, height: 340 });
  await memberSignIn(page, 'buyer1@carza.test');
  await signOutFromMenu(page);
});

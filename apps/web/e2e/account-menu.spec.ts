import { expect, test } from '@playwright/test';
import { memberSignIn, signOutFromMenu } from './helpers';

test.beforeEach(({ page }) =>
  page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok')),
);

// A menu can be taller than the screen: on a small phone, or on any phone held sideways. It scrolls then,
// so that its last entry can be reached.
test('the whole account menu can be reached on a phone held sideways', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 340 });
  await memberSignIn(page, 'buyer1@carza.test');
  await signOutFromMenu(page);
});

// A finger beside an open menu closes it as it lands. The rest of the same tap used to press what was
// under it: a post opened, a tab changed.
test('a tap beside an open menu only closes it', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'A mouse never pressed anything through a menu.');
  await memberSignIn(page, 'buyer1@carza.test');
  const tab = page.getByRole('link', { name: 'Events', exact: true });
  await tab.evaluate((link) =>
    link.addEventListener('click', () => {
      const { dataset } = document.body;
      dataset.presses = `${Number(dataset.presses ?? 0) + 1}`;
    }),
  );
  const box = await tab.boundingBox();
  if (!box) throw new Error('The Events tab is not on the screen.');
  const press = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);

  await page.getByRole('button', { name: 'Account menu' }).tap();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await press();
  await expect(menu).toBeHidden();
  await press();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.locator('body')).toHaveAttribute('data-presses', '1');
});

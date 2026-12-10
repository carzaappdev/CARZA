import { expect, test, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Coastal Drive, the driving game from the waitlist. In the full-experience build
// (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1) it is the sixth bottom tab, right of Profile, the game has an
// Exit back to the feed, and its menu has a Top 10 of members' top speeds. The launch build has no tab
// for it and keeps the game page as the kit ships it, with no board.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Builds exists only in the full-experience build, so it tells the two builds apart. */
const isFullApp = async (page: Page) => (await page.request.get('/builds')).status() !== 404;

test('Coastal Drive is the last bottom tab, opens the game, and the game exits back to the feed', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(!(await isFullApp(page)), 'The launch build has no tab for the game.');

  await page.goto('/?feed=for-you');
  const bar = page.getByRole('navigation', { name: 'Main' }).last();
  // Six icons, named for screen readers, with the game on the right of Profile.
  await expect(bar.getByRole('link')).toHaveCount(6);
  expect(
    await bar
      .getByRole('link')
      .evaluateAll((links) => links.map((a) => a.getAttribute('aria-label'))),
  ).toEqual(['Community', 'Marketplace', 'News', 'My Garage', 'Profile', 'Coastal Drive']);

  await bar.getByRole('link', { name: 'Coastal Drive' }).click();
  await expect(page).toHaveURL(/\/play$/);
  const start = page.getByRole('button', { name: 'Start driving' });
  const pause = page.getByRole('button', { name: 'Pause drive' });
  const exit = page.getByRole('link', { name: 'Exit' });
  await expect(start).toBeVisible();
  await expect(exit).toBeVisible();

  // The app's game is about speed: the kit's points are not shown anywhere in it.
  await expect(page.getByText('How points work')).toBeHidden();
  await expect(page.getByText(/^TOP SPEED/)).toBeVisible();
  await expect(page.getByText(/^BEST \d+ PTS$/)).toBeHidden();

  // Mid-drive there is no Exit under a thumb: it gives way to Pause, and comes back with the menu.
  await start.click();
  await expect(pause).toBeVisible();
  await expect(exit).toBeHidden();
  await expect(page.locator('.speed-stat')).toBeVisible();
  await expect(page.locator('.score-stat')).toBeHidden();
  await pause.click();
  await expect(exit).toBeVisible();
  await expect(page.getByText(/points ·/)).toBeHidden();

  await exit.click();
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Coastal Drive' })).toBeVisible();
});

// ---------------------------------------------------------------------------------------------------
// The Top 10, ranked by top speed. Nobody steers in these runs: the first car ahead ends each one within a
// few seconds, at 70 MPH or so (the car starts at 56).
// ---------------------------------------------------------------------------------------------------

const board = (page: Page) => page.locator('#top10');
const rows = (page: Page) => board(page).getByRole('listitem');
const openBoard = async (page: Page) => {
  await board(page).getByText('Top 10', { exact: true }).click();
  await expect(rows(page).first()).toBeVisible();
};
const driveUntilTheCrash = async (page: Page) => {
  await page.getByRole('button', { name: /^(Start driving|Play again)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Game over' })).toBeVisible({ timeout: 30_000 });
};
const ask = (page: Page, data: object) => page.request.post('/api/game', { data });

test('a member’s run lands on the Top 10 under their username, and stays there', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(!(await isFullApp(page)), 'The launch build has no board.');

  await memberSignIn(page, 'metro-staff@carza.test');
  await page.goto('/play');
  // Folded away until asked for; then the top speeds, fastest first (the seed's sample scores).
  await expect(board(page)).toHaveJSProperty('open', false);
  await openBoard(page);
  await expect(rows(page).first()).toContainText('@buyer1');
  await expect(board(page).getByRole('button', { name: /Remove/ })).toHaveCount(0);
  await board(page).getByText('Top 10', { exact: true }).click();

  await driveUntilTheCrash(page);
  // The board opens by itself, with the member on it and marked as theirs, by their top speed.
  await expect(board(page)).toHaveJSProperty('open', true);
  const playAgain = page.getByRole('button', { name: 'Play again' });
  const atGameOver = await playAgain.boundingBox();
  const mine = rows(page).filter({ hasText: '@metro_staff (you)' });
  await expect(mine).toBeVisible();
  await expect(mine).toContainText(/\d+ MPH$/);
  await expect(board(page).getByRole('status')).toHaveText(
    /^(New personal best saved\.|Your best is still \d+ MPH\.)$/,
  );
  // The car starts at 56 MPH and only gets faster. The results show that speed, and no score.
  expect(Number(await page.locator('#final-speed').textContent())).toBeGreaterThan(55);
  await expect(page.getByText('Top speed', { exact: true })).toBeVisible();
  await expect(page.getByText('Final score')).toBeHidden();
  // Nothing moved under a thumb when the rows arrived: the list keeps its height.
  expect((await playAgain.boundingBox())?.y).toBe(atGameOver?.y);

  // Saved, not just drawn: a fresh page has it too.
  await page.reload();
  await openBoard(page);
  await expect(rows(page).filter({ hasText: '@metro_staff (you)' })).toBeVisible();

  // The server has the last word. A run that began a moment ago cannot have reached this speed, a run
  // counts once, and only Carza admins can take someone off the board.
  expect((await ask(page, { do: 'start' })).status()).toBe(200);
  const tall = await (await ask(page, { do: 'score', score: 900 })).json();
  expect(tall.data.status).toBe('refused');
  const second = await (await ask(page, { do: 'score', score: 60 })).json();
  expect(second.data.status).toBe('no_run');
  expect((await ask(page, { do: 'remove', username: 'buyer1' })).status()).toBe(403);
  expect((await ask(page, { do: 'score', score: -5 })).status()).toBe(400);
  expect((await ask(page, { do: 'score', score: 5000 })).status()).toBe(400);
  await page.reload();
  await openBoard(page);
  await expect(rows(page).first()).toContainText('@buyer1');
  await expect(rows(page).filter({ hasText: '900 MPH' })).toHaveCount(0);
});

test('a visitor sees the Top 10 and is asked to log in; their run saves nothing', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(!(await isFullApp(page)), 'The launch build has no board.');

  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/game')) {
      posts.push(request.postData() ?? '');
    }
  });
  await page.goto('/play');
  await openBoard(page);
  await expect(board(page).getByRole('link', { name: 'Log in' })).toHaveAttribute(
    'href',
    '/sign-in?next=%2Fplay',
  );

  await driveUntilTheCrash(page);
  await expect(board(page)).toHaveJSProperty('open', true);
  await expect(rows(page).first()).toBeVisible();
  await expect(rows(page).filter({ hasText: '(you)' })).toHaveCount(0);
  await expect(board(page).getByRole('status')).toHaveText('Log in to get on the board.');
  expect(posts).toEqual([]);

  // Nothing can be written without an account, whatever is sent.
  for (const data of [
    { do: 'start' },
    { do: 'score', score: 5000 },
    { do: 'remove', username: 'buyer1' },
  ]) {
    expect((await ask(page, data)).status()).toBe(401);
  }
});

test.describe('in a language that writes numbers with other digits', () => {
  test.use({ locale: 'ar-EG' });

  test('the top speed on screen is the number that is handed in', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
    test.skip(!(await isFullApp(page)), 'The launch build has no board.');

    await memberSignIn(page, 'volt-staff@carza.test');
    await page.goto('/play');
    await expect(page.getByRole('button', { name: 'Start driving' })).toBeVisible();
    const handedIn = page.waitForRequest(
      (request) => request.method() === 'POST' && request.postDataJSON()?.do === 'score',
    );
    await driveUntilTheCrash(page);
    // The game writes speeds with plain digits whatever the language (points it writes the language's
    // way), and that plain number is what the board is given.
    const shown = (await page.locator('#final-speed').textContent()) ?? '';
    expect(shown).toMatch(/^\d+$/);
    expect((await handedIn).postDataJSON()).toEqual({ do: 'score', score: Number(shown) });
    await expect(rows(page).filter({ hasText: '@volt_staff (you)' })).toBeVisible();
  });
});

test('a Carza admin can take a member off the Top 10, and is never on it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(!(await isFullApp(page)), 'The launch build has no board.');

  await memberSignIn(page, 'admin@carza.test');
  await page.goto('/play');
  await openBoard(page);
  const note = board(page).getByRole('status');
  await expect(note).toHaveText('Carza’s own accounts aren’t ranked.');
  const row = rows(page).filter({ hasText: '@buyer3' });
  test.skip(
    (await row.count()) === 0,
    'Already taken off by an earlier run: reset the local database to run this again.',
  );

  let question = '';
  page.once('dialog', (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await row.getByRole('button', { name: 'Remove @buyer3 from the board' }).click();
  await expect(row).toHaveCount(0);
  expect(question).toContain('@buyer3');
  await expect(note).toHaveText('@buyer3 is off the board.');

  // Gone for good, for everyone: a fresh page does not have the row either.
  await page.reload();
  await openBoard(page);
  await expect(rows(page).filter({ hasText: '@buyer3' })).toHaveCount(0);
  await expect(rows(page).first()).toContainText('@buyer1');

  // Carza's own accounts can play, and are told their run was saved, but the board never lists them.
  await board(page).getByText('Top 10', { exact: true }).click();
  await driveUntilTheCrash(page);
  await expect(board(page)).toHaveJSProperty('open', true);
  await expect(note).toHaveText(
    /^(New personal best saved\.|Your best is still \d+ MPH\.) Carza’s own accounts aren’t ranked\.$/,
  );
  await expect(rows(page).first()).toBeVisible();
  await expect(rows(page).filter({ hasText: '(you)' })).toHaveCount(0);
  await expect(rows(page).filter({ hasText: '@admin' })).toHaveCount(0);
  await page.reload();
  await openBoard(page);
  await expect(note).toHaveText(/^Your best: \d+ MPH\. Carza’s own accounts aren’t ranked\.$/);
});

test('the picture is redrawn when the page changes size without the window saying so', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(!(await isFullApp(page)), 'The fix is part of the full app’s game page.');

  await page.goto('/play');
  await expect(page.getByRole('button', { name: 'Start driving' })).toBeVisible();
  // How far the shape the game drew for is from the shape it is shown at: 0 when they match. A picture
  // drawn for one shape and shown at another is stretched.
  const stretch = () =>
    page.locator('#road').evaluate((road) => {
      const canvas = road as HTMLCanvasElement;
      return Math.abs(canvas.width / canvas.height - canvas.clientWidth / canvas.clientHeight);
    });
  expect(await stretch()).toBeLessThan(0.02);

  // As on a phone when a keyboard closes or the browser's bars settle: the page changes height, and
  // the window never announces it (the game itself only listens to the window).
  const main = page.locator('main');
  await main.evaluate((el) => (el.style.height = '300px'));
  await expect.poll(stretch).toBeLessThan(0.02);
  await main.evaluate((el) => (el.style.height = ''));
  await expect.poll(stretch).toBeLessThan(0.02);
});

test('the launch build has no game tab and serves the game as the kit ships it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(await isFullApp(page), 'Covered above for the full-experience build.');

  await page.goto('/play');
  await expect(page.getByRole('button', { name: 'Start driving' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Exit' })).toHaveCount(0);
  // No board either, on the page or behind it, and the kit's points are on show as it ships them.
  await expect(page.locator('#top10')).toHaveCount(0);
  await expect(page.getByText('How points work')).toBeVisible();
  expect((await page.request.get('/api/game')).status()).toBe(404);
  expect((await page.request.post('/api/game', { data: { do: 'start' } })).status()).toBe(404);

  await page.goto('/?feed=for-you');
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Coastal Drive/ })).toHaveCount(0);
});

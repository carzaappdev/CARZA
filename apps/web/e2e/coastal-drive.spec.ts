import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';

// Coastal Drive, the waitlist's game at /play, as CARZA serves it: speed only (the kit's points are
// hidden), a picture that keeps its shape, and a Top 10 for people who joined the waitlist, each under a
// name they choose once.
//
// Nobody steers in these runs: the first car ahead ends each one within a few seconds, at 70 MPH or so
// (the car starts at 56). The waitlist is joined through its own endpoint, as the Coming Soon form does;
// that needs the server to have the local stack's secret key and a WAITLIST_GAME_SECRET.

const board = (page: Page) => page.locator('#top10');
const rows = (page: Page) => board(page).getByRole('listitem');
const note = (page: Page) => board(page).getByRole('status');
const nameBox = (page: Page) => board(page).getByLabel('Your name on the board');
const openBoard = (page: Page) => board(page).getByText('Top 10', { exact: true }).click();
const driveUntilTheCrash = async (page: Page) => {
  await page.getByRole('button', { name: /^(Start driving|Play again)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Game over' })).toBeVisible({ timeout: 30_000 });
};
const ask = (page: Page, data: object) => page.request.post('/api/game', { data });
/** A name nobody has used: runs of this file never clash with each other. */
const fresh = (who: string) => `${who}_${randomUUID().slice(0, 8)}`;

/** Joins the waitlist from this page, as the form does, which gives the browser its play pass. */
async function joinTheWaitlist(page: Page) {
  const joined = await page.evaluate(
    async (email) => {
      const response = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      return { status: response.status, body: await response.json() };
    },
    `${fresh('e2e')}@waitlist.test`,
  );
  expect(joined).toMatchObject({ status: 201, body: { ok: true, data: { play: true } } });
}

test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
});

test('the game shows speed only: no points anywhere', async ({ page }) => {
  await page.goto('/play');
  const start = page.getByRole('button', { name: 'Start driving' });
  await expect(start).toBeVisible();
  await expect(page.getByText('How points work')).toBeHidden();
  await expect(page.getByText(/^TOP SPEED/)).toBeVisible();
  await expect(page.getByText(/^BEST \d+ PTS$/)).toBeHidden();

  await start.click();
  await expect(page.locator('.speed-stat')).toBeVisible();
  await expect(page.locator('.score-stat')).toBeHidden();
  await page.getByRole('button', { name: 'Pause drive' }).click();
  await expect(page.getByRole('heading', { name: 'Drive paused' })).toBeVisible();
  await expect(page.getByText(/points ·/)).toBeHidden();

  await page.getByRole('button', { name: 'Resume drive' }).click();
  await expect(page.getByRole('heading', { name: 'Game over' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Top speed', { exact: true })).toBeVisible();
  await expect(page.getByText('Final score')).toBeHidden();
});

test('the picture is redrawn when the page changes size without the window saying so', async ({
  page,
}) => {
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

test('a visitor who has not joined the waitlist sees the Top 10 and is sent to join; their run saves nothing', async ({
  page,
}) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/game')) {
      posts.push(request.postData() ?? '');
    }
  });
  await page.goto('/play');
  await expect(board(page)).toHaveJSProperty('open', false);
  await openBoard(page);
  await expect(board(page).getByRole('link', { name: 'Join the waitlist' })).toHaveAttribute(
    'href',
    '/',
  );
  await expect(nameBox(page)).toBeHidden();

  await driveUntilTheCrash(page);
  await expect(board(page)).toHaveJSProperty('open', true);
  await expect(note(page)).toContainText('Join the waitlist to get on the board.');
  await expect(rows(page).filter({ hasText: '(you)' })).toHaveCount(0);
  expect(posts).toEqual([]);

  // Nothing can be written without a play pass, whatever is sent.
  for (const data of [
    { do: 'start' },
    { do: 'score', score: 500 },
    { do: 'name', name: fresh('nopass') },
    { do: 'remove', username: 'someone' },
  ]) {
    expect((await ask(page, data)).status()).toBe(401);
  }
  // And another site can't post here at all, whoever's browser it borrows.
  const elsewhere = await page.request.post('/api/game', {
    data: { do: 'start' },
    headers: { origin: 'https://elsewhere.example' },
  });
  expect(elsewhere.status()).toBe(403);
});

test('a waitlist member’s run goes on the Top 10 under the name they choose, once', async ({
  page,
}) => {
  await page.goto('/play');
  await joinTheWaitlist(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start driving' })).toBeVisible();

  const handedIn = page.waitForRequest(
    (request) => request.method() === 'POST' && request.postDataJSON()?.do === 'score',
  );
  await driveUntilTheCrash(page);
  // The board opens by itself and asks for a name: the speed is saved, and waits for one.
  await expect(board(page)).toHaveJSProperty('open', true);
  const shown = (await page.locator('#final-speed').textContent()) ?? '';
  expect(Number(shown)).toBeGreaterThan(55);
  expect((await handedIn).postDataJSON()).toEqual({ do: 'score', score: Number(shown) });
  await expect(note(page)).toHaveText(
    `Your best: ${shown} MPH. Pick a name to put it on the board.`,
  );
  await expect(nameBox(page)).toBeVisible();
  await expect(rows(page).filter({ hasText: '(you)' })).toHaveCount(0);
  const playAgain = page.getByRole('button', { name: 'Play again' });
  const before = await playAgain.boundingBox();

  // A name that won't do is turned down with the reason, and the box stays.
  for (const [name, reason] of [
    ['no', 'Use 3 to 20 letters, numbers or underscores.'],
    ['Carza_Admin', 'That name is taken. Try another.'],
  ] as const) {
    await nameBox(page).fill(name);
    await board(page).getByRole('button', { name: 'Save' }).click();
    await expect(note(page)).toHaveText(reason);
    await expect(nameBox(page)).toBeVisible();
  }

  // Capitals are taken as lowercase. The row appears, marked as theirs, and the box is gone for good.
  const name = fresh('Racer');
  await nameBox(page).fill(name);
  await nameBox(page).press('Enter');
  const mine = rows(page).filter({ hasText: `@${name.toLowerCase()} (you)` });
  await expect(mine).toBeVisible();
  await expect(mine).toContainText(`${shown} MPH`);
  await expect(note(page)).toHaveText('Name saved.');
  await expect(nameBox(page)).toBeHidden();
  // Nothing moved under a thumb while all that happened: the box keeps its height.
  expect((await playAgain.boundingBox())?.y).toBe(before?.y);

  // Saved, not just drawn: a fresh page has it too, and never asks for a name again.
  await page.reload();
  await openBoard(page);
  await expect(rows(page).filter({ hasText: `@${name.toLowerCase()} (you)` })).toBeVisible();
  await expect(nameBox(page)).toBeHidden();
  const renamed = await (await ask(page, { do: 'name', name: fresh('other') })).json();
  expect(renamed.data.status).toBe('named');

  // Joining again from the same browser (another email) keeps them who they are on the board.
  await joinTheWaitlist(page);
  await page.reload();
  await openBoard(page);
  await expect(rows(page).filter({ hasText: `@${name.toLowerCase()} (you)` })).toBeVisible();

  // The server has the last word on speeds: a run that began a moment ago cannot have reached this,
  // and a run counts once.
  expect((await ask(page, { do: 'start' })).status()).toBe(200);
  const tall = await (await ask(page, { do: 'score', score: 900 })).json();
  expect(tall.data.status).toBe('refused');
  const second = await (await ask(page, { do: 'score', score: 60 })).json();
  expect(second.data.status).toBe('no_run');
  expect((await ask(page, { do: 'score', score: 5000 })).status()).toBe(400);
  expect((await ask(page, { do: 'remove', username: name.toLowerCase() })).status()).toBe(403);
});

/** A waitlist member in a browser of their own, already on the board at 100 MPH under `name`. */
async function memberOnTheBoard(browser: Browser, baseURL: string | undefined, name: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto('/play');
  await joinTheWaitlist(page);
  expect((await ask(page, { do: 'start' })).status()).toBe(200);
  expect((await (await ask(page, { do: 'score', score: 100 })).json()).data.status).toBe('best');
  expect((await (await ask(page, { do: 'name', name })).json()).data.status).toBe('saved');
  return { context, page };
}

test('a Carza admin can take a player off the Top 10, and they stay off', async ({
  page,
  browser,
  baseURL,
}) => {
  const name = fresh('rude');
  const player = await memberOnTheBoard(browser, baseURL, name);

  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await page.goto('/sign-in?next=%2Fplay');
  await page.getByLabel('Email').fill('admin@carza.test');
  await page.getByLabel('Password', { exact: true }).fill('password1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Start driving' })).toBeVisible();
  await openBoard(page);
  const row = rows(page).filter({ hasText: `@${name}` });
  await expect(row).toBeVisible();

  let question = '';
  page.once('dialog', (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await row.getByRole('button', { name: `Remove @${name} from the board` }).click();
  await expect(row).toHaveCount(0);
  expect(question).toContain(`@${name}`);
  await expect(note(page)).toHaveText(`@${name} is off the board.`);

  // Gone for everyone, and their later runs are not saved.
  await player.page.reload();
  await openBoard(player.page);
  await expect(rows(player.page).filter({ hasText: `@${name}` })).toHaveCount(0);
  expect((await ask(player.page, { do: 'start' })).status()).toBe(200);
  const later = await (await ask(player.page, { do: 'score', score: 90 })).json();
  expect(later.data.status).toBe('removed');
  await player.context.close();
});

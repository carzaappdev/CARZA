import { expect, test, type Locator, type Page } from '@playwright/test';
import { memberSignIn as signIn } from './helpers';

// A collection vehicle's 3D model: Carza's admins attach and publish it, and then anyone who can see
// the vehicle can open it from the photos, over the whole screen. Collections are part of the full-experience build
// (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides the routes, so this spec skips itself there.
const ADMIN = 'admin@carza.test';
const CREATOR = 'buyer2@carza.test';
const PROFILE = '/u/buyer2';
const NAME = 'Model Garage';
// A vehicle is named in one line. The 3D view sets its first word, the make, over the rest.
const CAR_MAKE = 'Test';
const CAR_MODEL = 'Coupe';
const CAR = `${CAR_MAKE} ${CAR_MODEL}`;

// Headless Chromium draws 3D in software, and only when told it may.
test.use({
  launchOptions: {
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

// A tiny PNG: enough for the uploader, which re-encodes every photo in the browser.
const PHOTO = {
  name: 'front.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGPUiDrBgA0wYRWlkwQAwkIBVpBvm1UAAAAASUVORK5CYII=',
    'base64',
  ),
};

/**
 * A real binary glTF, as small as one gets: a single triangle. The models Carza publishes are not
 * kept here. `more` adds to what the file says about itself.
 */
function glb(more: Record<string, unknown> = {}) {
  const corners = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const scene = JSON.stringify({
    ...more,
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
    bufferViews: [{ buffer: 0, byteLength: corners.length }],
    buffers: [{ byteLength: corners.length }],
  });
  const json = Buffer.from(scene.padEnd(Math.ceil(scene.length / 4) * 4, ' '));
  const chunk = (kind: number, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(kind, 4);
    return Buffer.concat([head, data]);
  };
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); // "glTF"
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + json.length + 8 + corners.length, 8);
  return Buffer.concat([head, chunk(0x4e4f534a, json), chunk(0x004e4942, corners)]);
}
const MODEL = { name: 'coupe.glb', mimeType: 'model/gltf-binary', buffer: glb() };
// Packed in a way the viewer could only unpack with code fetched from another company's servers.
const PACKED = {
  ...MODEL,
  name: 'packed.glb',
  buffer: glb({ extensionsRequired: ['KHR_draco_mesh_compression'] }),
};
// A picture with a model's name.
const NOT_A_MODEL = { ...MODEL, name: 'photo.glb', buffer: PHOTO.buffer };

/** The admin's switch on a member's profile. Leaves it in the wanted state. */
async function setCreator(page: Page, creator: boolean) {
  await page.goto(PROFILE);
  const on = page.getByRole('button', { name: 'Creator', exact: true });
  const off = page.getByRole('button', { name: 'Approve as Creator' });
  await expect(on.or(off)).toBeVisible();
  if ((await on.isVisible()) === creator) return;
  await (creator ? off : on).click();
  await expect(creator ? on : off).toBeVisible();
}

const featured = (page: Page) => page.getByRole('region', { name: 'Featured vehicle' });
/** The line under the photos that says whether there is a 3D view to open. */
const expectStatus = (page: Page, text: string) =>
  expect(featured(page).getByText(text, { exact: true })).toBeVisible();
/** The 3D view: a screen of its own, over the page. */
const studio = (page: Page) => page.getByRole('dialog', { name: `${CAR} in 3D` });
/** The model is on show in it. (The viewer keeps a status of its own, so this one is found by its words.) */
const expectOnShow = (page: Page) =>
  expect(studio(page).getByText('Drag to rotate', { exact: true })).toBeVisible();
const viewerLoaded = (page: Page) => page.evaluate(() => !!customElements.get('model-viewer'));

// The member is a Creator for this test only. Other specs sign in as them, so the approval is taken
// away again however the test ends.
let putBack: (() => Promise<void>) | undefined;
test.afterEach(async () => {
  await putBack?.();
  putBack = undefined;
});

test('a Carza admin attaches and publishes a 3D model, and a visitor opens it from the photos', async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const full = await page.request.get('/parts');
  test.skip(full.status() === 404, 'Collections are switched off in the launch build.');
  test.slow(); // two sign-ins, a photo upload and a 3D viewer

  // Three people: a Carza admin, the Creator, and (this page) a visitor who isn't signed in.
  const session = async (email: string) => {
    const context = await browser.newContext({ ...testInfo.project.use });
    const own = await context.newPage();
    await own.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
    // Say yes to the "are you sure?" prompts.
    own.on('dialog', (dialog) => void dialog.accept());
    await signIn(own, email);
    return own;
  };
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  const admin = await session(ADMIN);
  putBack = () => setCreator(admin, false);
  await setCreator(admin, true);

  // The Creator makes a collection with one vehicle. Nothing about 3D is theirs to do.
  const creator = await session(CREATOR);
  await creator.goto('/account/collections');
  await expect(creator.getByRole('heading', { name: 'Collections', level: 1 })).toBeVisible();
  const existing = creator.getByRole('link', { name: new RegExp(NAME) });
  const deleteCollection = async () => {
    await creator.getByRole('button', { name: 'Edit collection' }).click();
    await creator.getByRole('button', { name: 'Delete collection' }).click();
    await expect(creator).toHaveURL(PROFILE);
  };
  // (A run that stopped half way may have left the collection behind: start again.)
  if (await existing.count()) {
    await existing.first().click();
    await expect(creator.getByRole('heading', { name: NAME, level: 1 })).toBeVisible();
    await deleteCollection();
    await creator.goto('/account/collections');
  }
  await creator
    .getByRole('button', { name: /New collection|Create your first collection/ })
    .click();
  await creator.getByLabel('Collection name').fill(NAME);
  await creator.getByRole('button', { name: 'Create collection' }).click();
  await existing.click();
  await expect(creator).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);
  const collection = new URL(creator.url()).pathname;
  await creator.getByRole('button', { name: /Add a vehicle/ }).click();
  await creator.getByLabel('Vehicle', { exact: true }).fill(CAR);
  await creator.getByLabel('Year').fill('1999');
  await creator.getByLabel('Front 3/4 photo').setInputFiles(PHOTO);
  await expect(creator.getByRole('button', { name: 'Add vehicle' })).toBeEnabled();
  await creator.getByRole('button', { name: 'Add vehicle' }).click();
  await expect(featured(creator)).toContainText(`1999 ${CAR}`);
  await expect(featured(creator)).toContainText('3D MODEL PENDING');
  await expect(creator.getByRole('button', { name: 'View in 3D' })).toHaveCount(0);
  await expect(creator.getByRole('region', { name: '3D model, Carza admin' })).toHaveCount(0);

  // The admin attaches the model. It waits: only Carza's admins can open it.
  await admin.goto(collection);
  const panel = admin.getByRole('region', { name: '3D model, Carza admin' });
  await expect(panel).toContainText('No model yet');
  // A file that isn't a model, or one the viewer could only open with another site's help, goes
  // nowhere.
  const picker = panel.getByLabel(`3D model file for ${CAR}`);
  await picker.setInputFiles(NOT_A_MODEL);
  await expect(admin.getByText('That isn’t a .glb model file.')).toBeVisible();
  await picker.setInputFiles(PACKED);
  await expect(
    admin.getByText(/That model is compressed \(Draco, Basis or Meshopt\)/),
  ).toBeVisible();
  await expect(panel).toContainText('No model yet');
  await picker.setInputFiles(MODEL);
  await expect(panel).toContainText('Waiting for approval');
  const asked = admin.waitForRequest(/\/api\/vehicle-models\/[0-9a-f-]{36}$/);
  await admin.getByRole('button', { name: 'View in 3D' }).click();
  const modelPath = new URL((await asked).url()).pathname;
  await expectOnShow(admin);
  await admin.getByRole('button', { name: 'Photos' }).click();
  await expect(studio(admin)).toHaveCount(0);

  // Until it is published, the visitor and the Creator are told nothing, and its file is not theirs.
  await page.goto(collection);
  await expect(featured(page)).toContainText('3D MODEL PENDING');
  await expect(page.getByRole('button', { name: 'View in 3D' })).toHaveCount(0);
  expect((await page.request.get(modelPath)).status()).toBe(404);
  await creator.reload();
  await expect(featured(creator)).toContainText('3D MODEL PENDING');
  await expect(creator.getByRole('button', { name: 'View in 3D' })).toHaveCount(0);
  expect((await creator.request.get(modelPath)).status()).toBe(404);

  await panel.getByRole('button', { name: 'Publish' }).click();
  await expect(panel).toContainText('Published');

  // Published: the photos still come first, and nothing 3D is fetched until it is asked for.
  const fetched: string[] = [];
  page.on('request', (request) => fetched.push(new URL(request.url()).pathname));
  await page.goto(collection);
  await expect(featured(page).getByText('3D', { exact: true })).toBeVisible();
  const photo = featured(page).getByRole('img', { name: new RegExp(`${CAR}, .* reference photo`) });
  await expect(photo).toBeVisible();
  await expectStatus(page, 'Interactive view');
  await page.waitForLoadState('networkidle');
  const timesAsked = () => fetched.filter((path) => path === modelPath).length;
  expect(fetched.filter((path) => path.startsWith('/api/vehicle-models'))).toEqual([]);
  expect(await viewerLoaded(page)).toBe(false);
  // The list under it stays photos only.
  await expect(page.getByRole('button', { name: new RegExp(`${CAR}.*3D model`) })).toBeVisible();

  // A model that can't be fetched leaves the photos where they were, with a way to try again.
  await page.route('**/api/vehicle-models/**', (route) => route.fulfill({ status: 404 }));
  await page.getByRole('button', { name: 'View in 3D' }).click();
  await expectStatus(page, '3D unavailable. Photos shown.');
  await expect(studio(page)).toHaveCount(0);
  await expect(photo).toBeVisible();
  expect(timesAsked()).toBe(1);
  await page.unroute('**/api/vehicle-models/**');

  await page.getByRole('button', { name: 'Retry 3D' }).click();
  await expectOnShow(page);
  expect(await viewerLoaded(page)).toBe(true);
  // "Retry" asked again, rather than failing on what the first try was told.
  expect(timesAsked()).toBe(2);
  const viewer = studio(page).locator('model-viewer');
  await expect(viewer).toBeVisible();

  // The studio is the whole screen, over the page and the app's own bars, and the model fills it.
  const placeOf = async (part: Locator) => {
    const place = await part.boundingBox();
    if (!place) throw new Error('Part of the 3D view has no place on the page.');
    return place;
  };
  const screen = page.viewportSize();
  if (!screen) throw new Error('The page has no size.');
  const wholeScreen = (size: typeof screen) => ({ x: 0, y: 0, ...size });
  expect(await placeOf(studio(page))).toEqual(wholeScreen(screen));
  const box = await placeOf(viewer);
  expect(box).toEqual(wholeScreen(screen));

  // In it: the vehicle's make over its model at the top right, and Carza's logo at the bottom right.
  const [middle, right] = [box.width / 2, box.width];
  const make = await placeOf(studio(page).getByText(CAR_MAKE, { exact: true }));
  const model = await placeOf(studio(page).getByText(CAR_MODEL, { exact: true }));
  expect(make.y + make.height).toBeLessThanOrEqual(model.y);
  const logo = await placeOf(studio(page).getByAltText('Carza'));
  for (const part of [make, model, logo]) {
    expect(part.x).toBeGreaterThan(middle);
    expect(right - (part.x + part.width)).toBeLessThan(40);
  }
  for (const line of [make, model]) expect(line.y).toBeLessThan(box.height / 3);
  expect(box.height - (logo.y + logo.height)).toBeLessThan(box.height / 8);
  // The studio is the same light grey in both themes, as the photos' backdrop is.
  const backdrop = () => studio(page).evaluate((el) => getComputedStyle(el).backgroundImage);
  const inLight = await backdrop();
  expect(inLight).toContain('radial-gradient');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await backdrop()).toBe(inLight);
  await page.emulateMedia({ colorScheme: 'light' });

  // Dragging turns it, pinching brings it closer, and Reset puts it back. The title and the logo
  // are behind the model: a drag that starts on one turns the car like any other.
  type Orbit = { theta: number; radius: number };
  const orbit = () =>
    viewer.evaluate((el) => {
      const { theta, radius } = (el as unknown as { getCameraOrbit(): Orbit }).getCameraOrbit();
      return { theta, radius };
    });
  const opening = await orbit();
  const [x, y] = [middle, box.y + box.height / 2];
  const onTitle = [model.x + model.width / 2, model.y + model.height / 2] as const;
  await page.mouse.move(...onTitle);
  await page.mouse.down();
  await page.mouse.move(onTitle[0] - 160, onTitle[1], { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await orbit()).theta).not.toBeCloseTo(opening.theta, 1);

  const touch = await page.context().newCDPSession(page);
  const fingers = (spread: number) =>
    [-spread, spread].map((dx, id) => ({ x: Math.round(x + dx), y: Math.round(y), id }));
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(30) });
  for (const spread of [50, 70, 90, 110]) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: fingers(spread),
    });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await orbit()).radius).toBeLessThan(opening.radius * 0.95);

  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(async () => (await orbit()).theta).toBeCloseTo(opening.theta, 2);
  await expect.poll(async () => (await orbit()).radius).toBeCloseTo(opening.radius, 2);

  // The keyboard reaches the model as well as the buttons: Tab goes on from them to it, the arrow
  // keys turn the car from there, and Tab comes round to the buttons again.
  await page.getByRole('button', { name: 'Photos' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Reset' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(viewer).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await orbit()).theta).not.toBeCloseTo(opening.theta, 1);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Photos' })).toBeFocused();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(async () => (await orbit()).theta).toBeCloseTo(opening.theta, 2);

  // A phone held upright and then turned on its side is a stage of another shape: still the whole
  // screen, with the camera at the distance that shape calls for (nearer, on its side). Turned
  // back, it is where it was.
  const onItsSide = { width: screen.height, height: screen.width };
  await page.setViewportSize(onItsSide);
  await expect.poll(async () => (await orbit()).radius).toBeLessThan(opening.radius * 0.9);
  expect(await placeOf(studio(page))).toEqual(wholeScreen(onItsSide));
  await page.setViewportSize(screen);
  await expect.poll(async () => (await orbit()).radius).toBeCloseTo(opening.radius, 2);

  // Back to the photos, which were there all along: by the keyboard, which is then on the button
  // that opened the studio. Into 3D again costs nothing: the file is kept.
  await page.keyboard.press('Escape');
  await expect(studio(page)).toHaveCount(0);
  await expectStatus(page, 'Interactive view');
  await expect(page.locator('model-viewer')).toHaveCount(0);
  await expect(photo).toBeVisible();
  await expect(page.getByRole('button', { name: 'View in 3D' })).toBeFocused();
  await page.getByRole('button', { name: 'View in 3D' }).click();
  await expectOnShow(page);
  expect(timesAsked()).toBe(2);
  // And by the studio's own button.
  await page.getByRole('button', { name: 'Photos' }).click();
  await expect(studio(page)).toHaveCount(0);
  await expectStatus(page, 'Interactive view');

  // The model stays on show for as long as someone looks at it. (Seen by another visitor, in a
  // browser of their own, because a clock is wound on for everything open in one: the viewer gives
  // a model half a minute to get somewhere while it comes, and that count has to end once the
  // model is there.)
  const elsewhere = await browser.newContext({ ...testInfo.project.use });
  const watcher = await elsewhere.newPage();
  await watcher.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await watcher.clock.install();
  await watcher.goto(collection);
  // First they change their mind while the model is still coming: Cancel is not a failure.
  await watcher.route('**/api/vehicle-models/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue().catch(() => undefined);
  });
  await watcher.getByRole('button', { name: 'View in 3D' }).click();
  await expect(studio(watcher).getByText('Loading 3D…', { exact: true })).toBeVisible();
  await watcher.getByRole('button', { name: 'Cancel' }).click();
  await expect(studio(watcher)).toHaveCount(0);
  await expectStatus(watcher, 'Interactive view');
  await watcher.unroute('**/api/vehicle-models/**');
  // Then they open it, and look.
  await watcher.getByRole('button', { name: 'View in 3D' }).click();
  await expectOnShow(watcher);
  await watcher.clock.fastForward(31_000);
  // The checks below would pass at once on a page that hadn't yet drawn what the half minute
  // changed: this is the time it gets to draw it.
  await watcher.waitForTimeout(500);
  await expect(featured(watcher).getByText('3D unavailable. Photos shown.')).toHaveCount(0);
  await expectOnShow(watcher);
  await expect(studio(watcher).locator('model-viewer')).toHaveCount(1);
  await elsewhere.close();

  // The file is handed out through a link that lasts minutes, and only for a real model.
  const link = await page.request.get(modelPath, { maxRedirects: 0 });
  expect(link.status()).toBe(302);
  expect(link.headers().location).toContain('/storage/v1/object/sign/vehicle-models/');
  expect(link.headers()['cache-control']).toContain('private');
  expect((await page.request.get('/api/vehicle-models/not-an-id')).status()).toBe(404);
  expect(
    (await page.request.get('/api/vehicle-models/00000000-0000-4000-8000-000000000000')).status(),
  ).toBe(404);

  // Withdrawn, it is gone from the page and its file is refused again.
  await panel.getByRole('button', { name: 'Withdraw' }).click();
  await expect(panel).toContainText('Withdrawn');
  await page.goto(collection);
  await expect(featured(page)).toContainText('3D MODEL PENDING');
  await expect(page.getByRole('button', { name: 'View in 3D' })).toHaveCount(0);
  expect((await page.request.get(modelPath)).status()).toBe(404);

  // Put things back: the admin removes the model, the Creator deletes the collection, and the
  // approval is taken away again.
  await panel.getByRole('button', { name: 'Remove' }).click();
  await expect(panel).toContainText('No model yet');
  expect((await admin.request.get(modelPath)).status()).toBe(404);
  await creator.reload();
  await deleteCollection();
});

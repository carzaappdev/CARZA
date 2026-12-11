// @ts-check
// Coastal Drive as CARZA serves it (src/lib/coastal-drive-game-page.ts adds this script to the game's page).
//
// The game is a vendored kit and none of its files are edited. This script does two things from outside:
// it keeps the game's picture in step with the screen, and it runs the Top 10, which ranks players by
// the top speed of their best run. The same script serves both boards: the app's (signed-in members) and
// the waitlist's (people who joined, under a name they choose); /api/game says which it is talking to by
// what it sends. For the board it only watches a handful of the kit's elements, by id, and talks to
// /api/game:
//   * a tap on Start driving / Play again begins a run, and the server notes the time;
//   * the run's results coming on show means it is over, and its top speed is handed in;
//   * a player with a speed saved and no name yet is asked for one, once;
//   * the board loads with the page, when it is opened, after every run, and every 30 seconds while open.
// The speed is read here in the browser, so the server has the last word on what it saves.
(() => {
  const get = (/** @type {string} */ id) => document.getElementById(id);

  // The game measures the screen when it loads and when the window says it changed size. On a phone the
  // page can grow without that (the browser's bars settling, a keyboard going away), and a picture drawn
  // for the old size is then stretched to fit. So whenever the canvas itself changes size, the game is
  // told to measure again.
  const road = get('road');
  if (road && 'ResizeObserver' in window) {
    new ResizeObserver(() => dispatchEvent(new Event('resize'))).observe(road);
  }

  const result = get('run-result');
  const finalSpeed = get('final-speed');
  const setup = get('setting-options');
  const menu = get('menu');
  const board = /** @type {HTMLDetailsElement | null} */ (get('top10'));
  const list = board?.querySelector('ol');
  const note = board?.querySelector('p');
  const form = board?.querySelector('form');
  const field = form?.querySelector('input');
  // A kit without these has changed under us: no board, and the game plays on as it is.
  if (!get('go') || !result || !finalSpeed || !setup || !menu) return;
  if (!board || !list || !note || !form || !field) return;
  const help = /** @type {HTMLDetailsElement | null} */ (get('scoring-help'));

  /**
   * A row's `score` is a top speed in whole MPH.
   * @typedef {{ place: number, username: string, score: number, you: boolean }} Row
   * @typedef {{ rows: Row[], yourBest: number | null, player: boolean, needsName: boolean,
   *   join: { label: string, href: string }, canRemove: boolean, notice?: string }} Board
   * @typedef {{ status: number, body: { ok?: boolean, data?: unknown, error?: unknown } | null }} Answer
   */
  /** @type {Board | null} */
  let data = null;
  /** What became of the last run or of the name just chosen, in the server's words. */
  let message = '';
  /** What the server said about the name just tried. It goes above the name box, in place of the ask. */
  let nameSaid = '';
  /** The "run started" request of the run in progress. @type {Promise<Answer> | null} */
  let run = null;
  /** The end of a run is opening the board, and loads it itself. */
  let opening = false;
  let latest = 0;

  /** @param {object} [action] @returns {Promise<Answer>} */
  const ask = (action) =>
    fetch(
      '/api/game',
      action
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(action),
          }
        : { cache: 'no-store' },
    )
      .then(async (response) => ({
        status: response.status,
        body: await response.json().catch(() => null),
      }))
      .catch(() => ({ status: 0, body: null }));

  // One at a time, in the order they happened: a run's speed must reach the server before the next run starts.
  /** @type {Promise<Answer>} */
  let last = Promise.resolve({ status: 0, body: null });
  const send = (/** @type {object} */ action) => (last = last.then(() => ask(action)));

  /** What the server said in words, whether it did the thing or turned it down, if it answered at all. */
  const told = (/** @type {Answer} */ { body }) =>
    /** @type {{ message?: string } | null | undefined} */ (body?.ok ? body.data : body?.error)
      ?.message;

  const element = (/** @type {string} */ tag, /** @type {string} */ text) => {
    const made = document.createElement(tag);
    made.textContent = text;
    return made;
  };

  const removeButton = (/** @type {string} */ username) => {
    const button = /** @type {HTMLButtonElement} */ (element('button', 'Remove'));
    button.type = 'button';
    button.setAttribute('aria-label', `Remove @${username} from the board`);
    button.addEventListener('click', async () => {
      if (!confirm(`Take @${username} off the board? Their runs will stop counting.`)) return;
      const { status, body } = await send({ do: 'remove', username });
      await load();
      // Said in place of the usual line; the next refresh puts that back.
      note.textContent =
        status === 200 && body?.ok ? `@${username} is off the board.` : 'That didn’t work.';
    });
    return button;
  };

  const show = () => {
    if (!data) return;
    const { rows, yourBest, player, needsName, join, canRemove, notice } = data;
    list.replaceChildren(
      ...rows.map((row) => {
        const item = document.createElement('li');
        if (row.you) item.className = 'you';
        // Speeds are written plainly, as the game writes them: "103 MPH".
        const speed = element('b', String(row.score));
        speed.append(element('small', ' MPH'));
        item.append(
          element('span', String(row.place)),
          element('span', `@${row.username}${row.you ? ' (you)' : ''}`),
          speed,
        );
        if (canRemove) item.append(removeButton(row.username));
        return item;
      }),
    );
    // The name box shows for a player whose speed is saved and who has no name yet. It opens inside
    // the list's own box, so the menu keeps its height.
    form.hidden = !needsName;

    // Carza's own accounts play, but the board never lists them, and their line says so. It can run to
    // two lines, so the room for it is kept from the start (nothing moves when it arrives).
    board.classList.toggle('unranked', !!notice);
    const empty = rows.length ? '' : 'No runs yet. ';
    let line = `${empty}${join.label} to get on the board.`;
    if (needsName) {
      line = nameSaid || `Your best: ${yourBest} MPH. Pick a name to put it on the board.`;
    } else if (player) {
      const best = yourBest !== null && `Your best: ${yourBest} MPH.`;
      const placed = rows.some((row) => row.you);
      // What gets them on the board, for someone who can be on it and is not yet.
      const next = placed || notice ? '' : 'Finish a run to get on the board.';
      line = [message || best || `${empty}${next}`.trim(), notice].filter(Boolean).join(' ');
    }
    // Said once: the same line again would be read out again by a screen reader.
    if (note.textContent === line) return;
    if (player) {
      note.textContent = line;
      return;
    }
    const link = /** @type {HTMLAnchorElement} */ (element('a', join.label));
    link.href = join.href;
    note.replaceChildren(empty, link, ' to get on the board.');
  };

  const load = async (reveal = false) => {
    const mine = ++latest;
    const { status, body } = await ask();
    if (mine !== latest) return;
    if (status === 200 && body?.ok) {
      data = /** @type {Board} */ (body.data);
      show();
      // After a run, the player's own row is brought into the part of the list that shows.
      if (reveal) list.querySelector('.you')?.scrollIntoView({ block: 'nearest' });
    } else if (!data) {
      note.textContent = 'The board couldn’t be loaded.';
    }
  };

  // A tap on the big button, read before the game acts on it: with the results or the route picker on
  // show it starts a fresh run; with neither, it resumes a paused one.
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('#go')) return;
      if (result.hidden && setup.hidden) return;
      message = nameSaid = '';
      // Someone who is not a player yet drives without a run on record: there is nobody to save it for.
      run = data && !data.player ? null : send({ do: 'start' });
    },
    true,
  );

  // The results come on show when a run ends, and only then.
  new MutationObserver(async () => {
    if (result.hidden) return;
    const started = run;
    run = null;
    // Opened in the same breath as the menu. The list keeps a fixed height, so nothing moves under a
    // thumb when the rows arrive.
    opening = !board.open;
    board.open = true;
    // The game writes the run's top speed as a plain whole number of MPH.
    const speed = Number(finalSpeed.textContent);
    // Queued now, behind this run's own start and ahead of the next run's, however slow the network
    // is: the server judges a speed against the start it has on record. Nothing is handed in for a
    // start the server did not take.
    const handed =
      started &&
      (last = last.then(async () => {
        const begun = await started;
        return begun.status === 200 && Number.isInteger(speed)
          ? ask({ do: 'score', score: speed })
          : begun;
      }));
    const outcome = handed && (await handed);
    if (outcome && outcome.status !== 401) message = told(outcome) || 'That run couldn’t be saved.';
    load(true);
  }).observe(result, { attributes: true, attributeFilter: ['hidden'] });

  // The name is chosen once. A name the server turns down leaves the box open with the reason above it.
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const answer = await send({ do: 'name', name: field.value });
    message = nameSaid = told(answer) || 'That name couldn’t be saved.';
    await load(true);
    if (data?.needsName) field.focus();
  });

  board.addEventListener('toggle', () => {
    if (!board.open) return;
    // One list open at a time: the menu sits at the bottom of a phone screen and grows upwards.
    if (help) help.open = false;
    if (!opening) load();
    opening = false;
  });
  help?.addEventListener('toggle', () => {
    if (help.open) board.open = false;
  });

  setInterval(() => {
    // Not while a name is being typed: a refresh would talk over the box.
    if (board.open && !menu.hidden && !document.hidden && document.activeElement !== field) load();
  }, 30000);
  load();
})();

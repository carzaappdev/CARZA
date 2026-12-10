// @ts-check
// Coastal Drive inside the full app (src/lib/coastal-drive-in-app.ts adds this script to the game's page).
//
// The game is a vendored kit and none of its files are edited. This script does two things from outside:
// it keeps the game's picture in step with the screen, and it runs the Top 10, which ranks members by
// the top speed of their best run. For the board it only watches a handful of the kit's elements, by id,
// and talks to /api/game:
//   * a tap on Start driving / Play again begins a run, and the server notes the time;
//   * the run's results coming on show means it is over, and its top speed is handed in;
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
  // A kit without these has changed under us: no board, and the game plays on as it is.
  if (!get('go') || !result || !finalSpeed || !setup || !menu || !board || !list || !note) return;
  const help = /** @type {HTMLDetailsElement | null} */ (get('scoring-help'));

  /**
   * A row's `score` is a top speed in whole MPH.
   * @typedef {{ place: number, username: string, score: number, you: boolean }} Row
   * @typedef {{ rows: Row[], yourBest: number | null, signedIn: boolean, canRemove: boolean, ranked: boolean }} Board
   * @typedef {{ status: number, body: { ok?: boolean, data?: unknown } | null }} Answer
   */
  /** @type {Board | null} */
  let data = null;
  /** What became of the last run, in the server's words. */
  let message = '';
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
    const { rows, yourBest, signedIn, canRemove, ranked } = data;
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

    // Carza's own accounts (the official one and admins) play, but the board never lists them. Their
    // line can run to two, so the room for it is kept from the start (nothing moves when it arrives).
    const unranked = signedIn && ranked === false;
    board.classList.toggle('unranked', unranked);
    const empty = rows.length ? '' : 'No runs yet. ';
    let line = `${empty}Log in to get on the board.`;
    if (signedIn) {
      const best = yourBest !== null && `Your best: ${yourBest} MPH.`;
      const first = empty && (unranked ? empty.trim() : `${empty}Finish a run to be the first.`);
      line = [message || best || first, unranked && 'Carza’s own accounts aren’t ranked.']
        .filter(Boolean)
        .join(' ');
    }
    // Said once: the same line again would be read out again by a screen reader.
    if (note.textContent === line) return;
    if (signedIn) {
      note.textContent = line;
      return;
    }
    const login = /** @type {HTMLAnchorElement} */ (element('a', 'Log in'));
    login.href = '/sign-in?next=%2Fplay';
    note.replaceChildren(empty, login, ' to get on the board.');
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
      message = '';
      // Visitors play without a run on record: there is nobody to save a speed for.
      run = data && !data.signedIn ? null : send({ do: 'start' });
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
    let outcome = started && (await started);
    if (outcome && outcome.status === 200 && Number.isInteger(speed)) {
      outcome = await send({ do: 'score', score: speed });
    }
    if (outcome && outcome.status !== 401) {
      const told = /** @type {{ message?: string } | null} */ (
        outcome.body?.ok && outcome.body.data
      );
      message = told?.message || 'That run couldn’t be saved.';
    }
    load(true);
  }).observe(result, { attributes: true, attributeFilter: ['hidden'] });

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
    if (board.open && !menu.hidden && !document.hidden) load();
  }, 30000);
  load();
})();

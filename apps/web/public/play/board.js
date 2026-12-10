// @ts-check
// Coastal Drive's Top 10 (the full app only: src/lib/coastal-drive-in-app.ts adds it to the game's page).
//
// The game is a vendored kit and none of its files are edited. This script only watches a handful of the
// kit's elements, by id, and talks to /api/game:
//   * a tap on Start driving / Play again begins a run, and the server notes the time;
//   * the run's results coming on show means it is over, and its score is handed in;
//   * the board loads with the page, when it is opened, after every run, and every 30 seconds while open.
// The score is counted here in the browser, so the server has the last word on what it saves.
(() => {
  const get = (/** @type {string} */ id) => document.getElementById(id);
  const result = get('run-result');
  const finalScore = get('final-score');
  const setup = get('setting-options');
  const menu = get('menu');
  const board = /** @type {HTMLDetailsElement | null} */ (get('top10'));
  const list = board?.querySelector('ol');
  const note = board?.querySelector('p');
  // A kit without these has changed under us: no board, and the game plays on as it is.
  if (!get('go') || !result || !finalScore || !setup || !menu || !board || !list || !note) return;
  const help = /** @type {HTMLDetailsElement | null} */ (get('scoring-help'));

  /**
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

  // One at a time, in the order they happened: a score must reach the server before the next run starts.
  /** @type {Promise<Answer>} */
  let last = Promise.resolve({ status: 0, body: null });
  const send = (/** @type {object} */ action) => (last = last.then(() => ask(action)));

  // The game writes scores the way the visitor's language does ("1,234", "1.234", "١٬٢٣٤"), so they are
  // read back with the same digits.
  const digits = new Map(Array.from({ length: 10 }, (_, n) => [n.toLocaleString(), n]));
  const points = (/** @type {string} */ text) => {
    /** @type {number | null} */
    let total = null;
    for (const mark of text) {
      const digit = digits.get(mark);
      if (digit !== undefined) total = (total ?? 0) * 10 + digit;
    }
    return total;
  };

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
      if (!confirm(`Take @${username} off the board? Their scores will stop counting.`)) return;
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
        item.append(
          element('span', row.place.toLocaleString()),
          element('span', `@${row.username}${row.you ? ' (you)' : ''}`),
          element('b', row.score.toLocaleString()),
        );
        if (canRemove) item.append(removeButton(row.username));
        return item;
      }),
    );

    const empty = rows.length ? '' : 'No scores yet. ';
    let line = `${empty}Log in to get on the board.`;
    if (signedIn) {
      const best = yourBest !== null && `Your best: ${yourBest.toLocaleString()}.`;
      const first = empty && (ranked ? `${empty}Finish a run to be the first.` : empty.trim());
      // Carza's own accounts (the official one and admins) play, but the board never lists them.
      const unranked = !ranked && 'Carza’s own accounts aren’t ranked.';
      line = [message || best || first, unranked].filter(Boolean).join(' ');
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
      // Visitors play without a run on record: there is nobody to save a score for.
      run = data && !data.signedIn ? null : send({ do: 'start' });
    },
    true,
  );

  // The results come on show when a run ends, and only then.
  new MutationObserver(async () => {
    if (result.hidden) return;
    const started = run;
    run = null;
    // Opened in the same breath as the menu, with the rows already in hand, so nothing moves under a thumb.
    opening = !board.open;
    board.open = true;
    const score = points(finalScore.textContent ?? '');
    let outcome = started && (await started);
    if (outcome && outcome.status === 200 && score !== null) {
      outcome = await send({ do: 'score', score });
    }
    if (outcome && outcome.status !== 401) {
      const told = /** @type {{ message?: string } | null} */ (
        outcome.body?.ok && outcome.body.data
      );
      message = told?.message || 'That score couldn’t be saved.';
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

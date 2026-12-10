import { COASTAL_DRIVE_PAGE } from './coastal-drive-page';

/** Where the game's Exit leads: the feed itself (for a visitor who isn't signed in, "/" alone is the welcome screen). */
export const GAME_EXIT_HREF = '/?feed=for-you';

// Exit borrows the kit's own pill (.round-button, made for buttons) and its focus ring, and comes first in
// the row. Pause shows only while driving: no Exit then, when a stray tap would end the run.
//
// The app's game is about speed: the board ranks by top speed, and the owner decided (2026-12-10) that
// points have no place in it. The kit still counts them, so its points are hidden here, by rule: the
// counter while driving, the final score, the best score, "How points work", the "+25" and "+75" notes
// and the points line on the pause screen. The kit's markup those rules rely on is pinned by the unit test.
//
// The Top 10 is a fold-out where "How points work" was, in the kit's type and colours. The
// menu is pinned to the bottom of the screen and grows upwards, so the list keeps a fixed height: ten rows,
// or the room a phone has left (it scrolls inside that, cut halfway through a row where the browser can
// round, so it is plain there is more). Fixed, so that nothing above it moves under a thumb when the rows
// arrive a moment after the menu. On a phone held sideways the kit parks its fold-out beside the buttons;
// ours takes the right-hand end of that row, so the two never sit on top of each other.
const STYLE = `<style id="in-app">
#exit { order: -1; display: inline-flex; align-items: center; color: inherit; text-decoration: none; }
#exit:focus-visible { outline: 3px solid #9ee4e1; outline-offset: 4px; }
#hold:not([hidden]) ~ #exit { display: none; }
.score-stat, #run-result > div:first-child, .records > span:first-child, #scoring-help, #status[data-kind="near"], #status[data-kind="pass"] { display: none; }
#subtitle:has(+ #run-result[hidden] + #setting-options[hidden]) { display: none; }
#top10 ol { list-style: none; margin: 4px 0 0; padding: 0; width: min(100%, 340px); height: min(240px, max(96px, calc(100dvh - 470px))); height: min(240px, calc(round(down, max(96px, 100dvh - 482px), 24px) + 12px)); overflow-y: auto; font-variant-numeric: tabular-nums; }
#top10 li { display: grid; grid-template-columns: 2ch minmax(0, 1fr) auto auto; gap: 10px; align-items: center; min-height: 24px; }
#top10 li > span:first-child { text-align: right; color: #b7b9c8; }
#top10 li > span + span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#top10 li b { color: #fff0d7; }
#top10 li small { font-size: 12px; font-weight: 400; letter-spacing: .03em; color: #b7b9c8; }
#top10 li.you > span + span { color: #ffc0a3; }
#top10 li button { min-height: 28px; margin: 2px 0; padding: 0 10px; border: 1px solid #ffffff40; border-radius: 14px; background: #ffffff16; font-size: 12px; }
#top10 p { min-height: 1.6em; color: #b7b9c8; }
#top10.unranked p { min-height: 3.2em; }
#top10 a { color: #fff0d7; }
#top10 a:focus-visible { outline: 3px solid #9ee4e1; outline-offset: 4px; }
@media (max-height: 570px) and (min-width: 600px) {
  #top10 { left: auto; right: 0; }
  #top10[open] { background: #122137; }
  #top10 ol { width: 300px; height: min(240px, calc(100dvh - 150px)); height: min(240px, calc(round(down, 100dvh - 162px, 24px) + 12px)); }
}
</style>`;
const EXIT = `<a id="exit" class="round-button" href="${GAME_EXIT_HREF}">Exit</a>`;
const PAUSE = /<button id="hold"[^>]*>[^<]*<\/button>/;

const BOARD = `
        <details id="top10">
          <summary>Top 10</summary>
          <p role="status"></p>
          <ol role="list" aria-label="Top 10 top speeds"></ol>
        </details>`;
// Ours, not the kit's: public/play/board.js. It fills the list, hands each run's top speed to /api/game,
// and keeps the game's picture in step with the screen.
const BOARD_SCRIPT = '<script src="/play/board.js" defer></script>\n';
const HELP = /<details id="scoring-help">[\s\S]*?<\/details>/;
/** The kit's elements the board script reads. A kit without one of them gets no board. */
export const BOARD_HOOKS = ['go', 'run-result', 'final-speed', 'setting-options', 'menu'];

/**
 * The game page as the app serves it: the kit's page plus a way back into the app and the Top 10, and
 * without the kit's points. The kit is vendored as-is and replaced whole on every update
 * (docs/COMING_SOON.md), so nothing is edited there: a few lines of style, one link beside Pause, and a
 * list after "How points work" with its own script are added on the way out. A kit with no Pause button to sit beside is served untouched, one that has lost
 * something the board reads is served without the board, and the unit test says so either way.
 */
export function inAppGamePage(page = COASTAL_DRIVE_PAGE) {
  if (!PAUSE.test(page) || !page.includes('</head>')) return page;
  const withExit = page
    .replace('</head>', `${STYLE}</head>`)
    .replace(PAUSE, (pause) => pause + EXIT);
  if (!HELP.test(page) || !BOARD_HOOKS.every((id) => page.includes(` id="${id}"`))) return withExit;
  return withExit
    .replace('</head>', `${BOARD_SCRIPT}</head>`)
    .replace(HELP, (help) => help + BOARD);
}

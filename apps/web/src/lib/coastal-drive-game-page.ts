import { COASTAL_DRIVE_PAGE } from './coastal-drive-page';

// The game as CARZA serves it. The kit's files are vendored as they come and replaced whole on every
// update (docs/COMING_SOON.md), so nothing is edited there: a few lines of style, a fold-out with the
// Top 10 and one script of ours are added as the page goes out.
//
// Speed only. The board ranks by top speed, and the owner decided (2026-12-10) that points have no place
// in the game. The kit still counts them, so they are hidden by rule: the counter while driving, the
// final score, the best score, "How points work", the "+25" and "+75" notes and the points line on the
// pause screen. The pieces of the kit those rules rely on are pinned by the unit test.
//
// The Top 10 is a fold-out where "How points work" was, in the kit's type and colours. The menu is pinned
// to the bottom of the screen and grows upwards, so the list sits in a box of fixed height: ten rows, or
// the room a phone has left (it scrolls inside that, cut halfway through a row where the browser can
// round, so it is plain there is more). Fixed, so that nothing above it moves under a thumb when the rows
// arrive a moment after the menu; the box for choosing a name opens inside it for the same reason. On a
// phone held sideways the kit parks its fold-out beside the buttons; ours takes the right-hand end of
// that row.
const STYLE = `<style id="carza">
.score-stat, #run-result > div:first-child, .records > span:first-child, #scoring-help, #status[data-kind="near"], #status[data-kind="pass"] { display: none; }
#subtitle:has(+ #run-result[hidden] + #setting-options[hidden]) { display: none; }
#top10 > div { width: min(100%, 340px); margin-top: 4px; height: min(240px, max(96px, calc(100dvh - 470px))); height: min(240px, calc(round(down, max(96px, 100dvh - 482px), 24px) + 12px)); overflow-y: auto; }
#top10 ol { list-style: none; margin: 0; padding: 0; font-variant-numeric: tabular-nums; }
#top10 li { display: grid; grid-template-columns: 2ch minmax(0, 1fr) auto auto; gap: 10px; align-items: center; min-height: 24px; }
#top10 li > span:first-child { text-align: right; color: #b7b9c8; }
#top10 li > span + span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#top10 li b { color: #fff0d7; }
#top10 li small { font-size: 12px; font-weight: 400; letter-spacing: .03em; color: #b7b9c8; }
#top10 li.you > span + span { color: #ffc0a3; }
#top10 li button { min-height: 28px; margin: 2px 0; padding: 0 10px; border: 1px solid #ffffff40; border-radius: 14px; background: #ffffff16; font-size: 12px; }
#top10 p { min-height: 1.6em; color: #b7b9c8; }
#top10 a { color: #fff0d7; }
#top10 a:focus-visible, #top10 input:focus-visible { outline: 3px solid #9ee4e1; outline-offset: 2px; }
#top10 form { margin: 2px 2px 10px; }
#top10 form > span { display: flex; gap: 8px; }
#top10 input { flex: 1; min-width: 0; min-height: 40px; padding: 0 14px; border: 1px solid #ffffff55; border-radius: 20px; background: #101e31; color: #fff; font: inherit; font-size: 16px; }
#top10 form button { min-height: 40px; padding: 0 18px; border-radius: 20px; background: #fff0d7; color: #28232c; font-size: 14px; font-weight: 750; }
#top10 form small { display: block; margin-top: 6px; font-size: 12px; line-height: 1.4; color: #b7b9c8; }
@media (max-height: 570px) and (min-width: 600px) {
  #top10 { left: auto; right: 0; }
  #top10[open] { background: #122137; }
  #top10 > div { width: 300px; height: min(240px, calc(100dvh - 150px)); height: min(240px, calc(round(down, 100dvh - 162px, 24px) + 12px)); }
}
</style>`;

// The name box is hidden until the script finds a player who has a speed saved and no name yet.
const BOARD = `
        <details id="top10">
          <summary>Top 10</summary>
          <p role="status"></p>
          <div>
            <form hidden>
              <span>
                <input name="name" aria-label="Your name on the board" placeholder="your_name" maxlength="20" required autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done">
                <button>Save</button>
              </span>
              <small>Everyone sees it. 3 to 20 letters, numbers or _. It can’t be changed.</small>
            </form>
            <ol role="list" aria-label="Top 10 top speeds"></ol>
          </div>
        </details>`;
// Ours, not the kit's: public/play/board.js. It fills the list, hands each run's top speed to /api/game,
// and keeps the game's picture in step with the screen.
const SCRIPT = '<script src="/play/board.js" defer></script>\n';
const HELP = /<details id="scoring-help">[\s\S]*?<\/details>/;
/** The kit's elements the board script reads. A kit without one of them is served as it comes. */
export const BOARD_HOOKS = ['go', 'run-result', 'final-speed', 'setting-options', 'menu'];

/**
 * The kit's page with CARZA's additions. A kit that has lost something they depend on is served
 * untouched, and the unit test says so before that happens. With `board` off (COASTAL_DRIVE_BOARD=off)
 * the Top 10 is left out: the game is still speed only and still keeps its picture in shape, and the
 * script, finding no board, asks the server for nothing.
 */
export function gamePage(page = COASTAL_DRIVE_PAGE, board = true) {
  const fits =
    page.includes('</head>') &&
    HELP.test(page) &&
    BOARD_HOOKS.every((id) => page.includes(` id="${id}"`));
  if (!fits) return page;
  const ours = page.replace('</head>', `${STYLE}${SCRIPT}</head>`);
  return board ? ours.replace(HELP, (help) => help + BOARD) : ours;
}

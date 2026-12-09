import { COASTAL_DRIVE_PAGE } from './coastal-drive-page';

/** Where the game's Exit leads: the feed itself (for a visitor who isn't signed in, "/" alone is the welcome screen). */
export const GAME_EXIT_HREF = '/?feed=for-you';

// Exit borrows the kit's own pill (.round-button, made for buttons) and its focus ring, and comes first in
// the row. Pause shows only while driving: no Exit then, when a stray tap would end the run.
const STYLE = `<style id="in-app">
#exit { order: -1; display: inline-flex; align-items: center; color: inherit; text-decoration: none; }
#exit:focus-visible { outline: 3px solid #9ee4e1; outline-offset: 4px; }
#hold:not([hidden]) ~ #exit { display: none; }
</style>`;
const EXIT = `<a id="exit" class="round-button" href="${GAME_EXIT_HREF}">Exit</a>`;
const PAUSE = /<button id="hold"[^>]*>[^<]*<\/button>/;

/**
 * The game page as the app serves it: the kit's page plus a way back into the app. The kit is vendored
 * as-is and replaced whole on every update (docs/COMING_SOON.md), so nothing is edited there: a few lines
 * of style and one link beside Pause are added on the way out. A kit with no Pause button to sit beside
 * is served untouched, and the unit test says so.
 */
export function inAppGamePage(page = COASTAL_DRIVE_PAGE) {
  if (!PAUSE.test(page) || !page.includes('</head>')) return page;
  return page.replace('</head>', `${STYLE}</head>`).replace(PAUSE, (pause) => pause + EXIT);
}

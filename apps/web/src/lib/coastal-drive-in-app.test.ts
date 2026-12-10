import { describe, expect, it } from 'vitest';
import { BOARD_HOOKS, GAME_EXIT_HREF, inAppGamePage } from './coastal-drive-in-app';
import { COASTAL_DRIVE_PAGE } from './coastal-drive-page';

describe('Coastal Drive inside the app', () => {
  const page = inAppGamePage();

  it('adds one Exit link, in the top bar beside Pause, that leads back to the feed', () => {
    const exits = page.match(/<a id="exit"[^>]*>[^<]*<\/a>/g) ?? [];
    expect(exits).toHaveLength(1);
    expect(exits[0]).toContain(`href="${GAME_EXIT_HREF}"`);
    expect(exits[0]).toContain('>Exit<');
    // After Pause, inside the kit's own row of buttons: its styles and the "hide while driving" rule rely on it.
    const bar = page.slice(page.indexOf('<div class="top-actions">'), page.indexOf('</header>'));
    expect(bar.indexOf('id="hold"')).toBeGreaterThan(-1);
    expect(bar.indexOf('id="exit"')).toBeGreaterThan(bar.indexOf('id="hold"'));
  });

  it('leads to the feed itself, which a visitor who is not signed in can see too', () => {
    expect(GAME_EXIT_HREF).toBe('/?feed=for-you');
  });

  it('hides Exit while driving, when Pause is showing', () => {
    expect(page).toMatch(/#hold:not\(\[hidden\]\)\s*~\s*#exit\s*\{\s*display:\s*none/);
  });

  it('adds the Top 10 as a second fold-out, straight after "How points work", with its own script', () => {
    const boards = page.match(/<details id="top10">[\s\S]*?<\/details>/g) ?? [];
    expect(boards).toHaveLength(1);
    expect(boards[0]).toContain('<summary>Top 10</summary>');
    // An empty line and an empty list: the script fills them, as text, from /api/game. The line comes
    // first: the list keeps a fixed height, and what the player is told stays next to the buttons.
    expect(boards[0]).toMatch(/<p role="status"><\/p>\s*<ol[^>]*><\/ol>/);
    expect(page).toMatch(/#top10 ol \{[^}]*\bheight: min\(240px,/);
    expect(page).toMatch(/<details id="scoring-help">[\s\S]*?<\/details>\s*<details id="top10">/);
    // Our own file, outside the vendored folder, loaded after the kit's scripts.
    const scripts = page.match(/<script src="[^"]+" defer><\/script>/g) ?? [];
    expect(scripts.at(-1)).toBe('<script src="/play/board.js" defer></script>');
    expect(page.indexOf('/play/board.js')).toBeLessThan(page.indexOf('</head>'));
  });

  it('keeps the sideways-phone layout apart from the kit’s own fold-out', () => {
    expect(page).toMatch(
      /@media \(max-height: 570px\) and \(min-width: 600px\) \{\s*#top10 \{ left: auto; right: 0; \}/,
    );
  });

  it('changes nothing else in the kit’s page', () => {
    const added = page.match(/<style id="in-app">[\s\S]*?<\/style>/)?.[0] ?? '';
    expect(added).not.toBe('');
    const withoutOurs = page
      .replace(added, '')
      .replace(/<a id="exit"[^>]*>[^<]*<\/a>/, '')
      .replace(/\s*<details id="top10">[\s\S]*?<\/details>/, '')
      .replace('<script src="/play/board.js" defer></script>\n', '');
    expect(withoutOurs).toBe(COASTAL_DRIVE_PAGE);
  });

  it('serves the kit’s page untouched if a new kit has no Pause button to sit beside', () => {
    const newKit = COASTAL_DRIVE_PAGE.replace('id="hold"', 'id="pause"');
    expect(inAppGamePage(newKit)).toBe(newKit);
  });

  // The board's script finds the game's state through these ids. If a kit update renames one, this fails
  // here rather than as a board that silently never saves a score.
  it.each(BOARD_HOOKS)('the kit still has the element the board reads: #%s', (id) => {
    expect(COASTAL_DRIVE_PAGE).toContain(` id="${id}"`);
    const newKit = COASTAL_DRIVE_PAGE.replace(` id="${id}"`, ` id="${id}-renamed"`);
    const served = inAppGamePage(newKit);
    expect(served).not.toContain('id="top10"');
    expect(served).not.toContain('/play/board.js');
    // Exit does not depend on the board.
    expect(served).toContain('<a id="exit"');
  });

  it('serves the game without the board if a new kit has no "How points work" to sit under', () => {
    const newKit = COASTAL_DRIVE_PAGE.replace('id="scoring-help"', 'id="help"');
    const served = inAppGamePage(newKit);
    expect(served).not.toContain('id="top10"');
    expect(served).not.toContain('/play/board.js');
    expect(served).toContain('<a id="exit"');
  });
});

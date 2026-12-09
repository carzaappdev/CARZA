import { describe, expect, it } from 'vitest';
import { GAME_EXIT_HREF, inAppGamePage } from './coastal-drive-in-app';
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

  it('changes nothing else in the kit’s page', () => {
    const added = page.match(/<style id="in-app">[\s\S]*?<\/style>/)?.[0] ?? '';
    expect(added).not.toBe('');
    const withoutOurs = page.replace(added, '').replace(/<a id="exit"[^>]*>[^<]*<\/a>/, '');
    expect(withoutOurs).toBe(COASTAL_DRIVE_PAGE);
  });

  it('serves the kit’s page untouched if a new kit has no Pause button to sit beside', () => {
    const newKit = COASTAL_DRIVE_PAGE.replace('id="hold"', 'id="pause"');
    expect(inAppGamePage(newKit)).toBe(newKit);
  });
});

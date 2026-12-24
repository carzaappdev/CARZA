import { useEffect, useRef, useState } from 'react';

const QUESTION = 'Leave without saving? What you changed on this page will be lost.';

/**
 * Asks before a form with unsaved changes is left: by a link (the tabs, Cancel and the back arrow are
 * all links) or a button marked `data-leaves` (Exit), by the browser's Back where the browser lets a
 * page ask, and, in the browser's own words, when the page is closed or loaded again.
 *
 * The form says when something changes (`onChange`), when it sends (`saving`), and when that is saved
 * (`saved`): what was typed in between still isn't.
 */
export function useLeaveWarning() {
  const [unsaved, setUnsaved] = useState(false);
  const changed = useRef(false);

  useEffect(() => {
    if (!unsaved) return;
    // Someone who said yes to a link isn't asked again by the browser.
    let leaving = false;

    const onClick = (event: MouseEvent) => {
      const way = event.target instanceof Element ? event.target.closest('a, [data-leaves]') : null;
      if (!way) return;
      if (way instanceof HTMLAnchorElement) {
        const opensElsewhere =
          event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (!way.href || way.target === '_blank' || opensElsewhere) return;
        // Calls, emails and other sites: not this app's pages (another site is left to `onUnload`).
        if (way.origin !== window.location.origin) return;
        // To the page that is already open: the form stays as it is.
        if (way.href === window.location.href) return;
      }
      leaving = window.confirm(QUESTION);
      if (leaving) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onNavigate = (event: NavigateEvent) => {
      if (event.navigationType !== 'traverse' || !event.cancelable || leaving) return;
      if (!window.confirm(QUESTION)) event.preventDefault();
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (!leaving) event.preventDefault();
    };

    // On the way down to the link, so that it is asked before the link does anything.
    window.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    const navigation = 'navigation' in window ? window.navigation : null;
    navigation?.addEventListener('navigate', onNavigate);
    return () => {
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
      navigation?.removeEventListener('navigate', onNavigate);
    };
  }, [unsaved]);

  return {
    onChange: () => {
      changed.current = true;
      setUnsaved(true);
    },
    saving: () => {
      changed.current = false;
    },
    saved: () => setUnsaved(changed.current),
  };
}

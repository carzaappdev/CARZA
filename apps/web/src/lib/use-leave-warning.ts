import { useEffect } from 'react';

const QUESTION = 'Leave without saving? What you changed on this page will be lost.';

/**
 * While `unsaved`, asks before the page is left: by a link (the tabs, Cancel and the back arrow are
 * all links), by the browser's Back where the browser lets a page ask, and, in the browser's own
 * words, when the page is closed or loaded again.
 */
export function useLeaveWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    // Someone who said yes to a link isn't asked again by the browser.
    let leaving = false;

    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      const opensElsewhere =
        event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
      if (!link?.href || link.target === '_blank' || opensElsewhere) return;
      // Calls, emails and other sites: not this app's pages (another site is left to `onUnload`).
      if (link.origin !== window.location.origin) return;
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
}

/**
 * The iPhone app around this page (apps/ios), and what it does when a page asks. The other side is
 * SiteController.swift: whoever has an older version of the app keeps the asks that version knows.
 */
type IphoneApp = {
  /** Where this phone's alerts stand. `alerts-on` asks the member first, so only from a tap. */
  postMessage(ask: {
    do: 'alerts' | 'alerts-on';
  }): Promise<{ permission: NotificationPermission; token?: string }>;
  /** `tap`: a light tap felt in the hand. `sign-in`: iOS's own window for Google or Apple, until it closes. */
  postMessage(ask: { do: 'alerts-off' | 'tap' } | { do: 'sign-in'; url: string }): Promise<void>;
};

declare global {
  interface Window {
    webkit?: { messageHandlers?: { carza?: IphoneApp } };
  }
}

/** The app this page is shown in, or null in a browser. */
export function iphoneApp() {
  return window.webkit?.messageHandlers?.carza ?? null;
}

/** A light tap the hand feels, for a like. Only the app can: Safari has none for pages. */
export function feel() {
  void iphoneApp()?.postMessage({ do: 'tap' });
}

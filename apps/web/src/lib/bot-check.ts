/** What Carza uses of Cloudflare's script (Turnstile). */
export interface Turnstile {
  render(place: HTMLElement, options: Record<string, unknown>): string | null | undefined;
  reset(widget: string): void;
  remove(widget: string): void;
}

/** How long a form waits for a pass while nothing is being asked of the person. */
export const PATIENCE_MS = 20_000;

/**
 * One form's bot check: it gets a pass from Cloudflare Turnstile, which goes along with the sign-in,
 * sign-up or email request, and Supabase looks at it. A pass works once and for five minutes, so every
 * try takes a new one. Without a site key (previews, local builds) there is no check.
 *
 * It never stops a form by itself: when no pass can be had (the script is blocked, Cloudflare doesn't
 * answer), the request goes without one, and Supabase decides (`captcha_failed` once its protection is on).
 */
export function createBotCheck({
  siteKey,
  load,
  onAsk,
}: {
  siteKey: string | undefined;
  load: () => Promise<Turnstile>;
  /** Whether the person has to tick a box right now. Most never have to. */
  onAsk: (asking: boolean) => void;
}) {
  let turnstile: Turnstile | null = null;
  let widget: string | null = null;
  let started = false;
  let pass: string | null = null;
  // The widget gives nothing more until it is reset: its pass was taken, or it failed.
  let done = false;
  let asking = false;
  let waiting: ((pass: string | null) => void) | null = null;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function settle(value: string | null) {
    clearTimeout(deadline);
    if (!waiting) return void (pass = value);
    waiting(value);
    waiting = null;
  }

  function setDeadline() {
    clearTimeout(deadline);
    if (waiting && !asking) deadline = setTimeout(() => settle(null), PATIENCE_MS);
  }

  function ask(value: boolean) {
    asking = value;
    onAsk(value);
    setDeadline();
  }

  function fail() {
    done = true;
    settle(null);
    return true; // dealt with: Turnstile needn't write it to the console
  }

  function draw(api: Turnstile, element: HTMLElement) {
    // A widget that fills the row is 300 px wide at least; `compact` fits the smallest phones.
    const room = element.closest('form')?.clientWidth ?? 0;
    turnstile = api;
    widget =
      api.render(element, {
        sitekey: siteKey,
        appearance: 'interaction-only',
        size: room < 300 ? 'compact' : 'flexible',
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
        'response-field': false,
        callback: settle,
        'expired-callback': () => void (pass = null), // it gets a new one by itself
        'error-callback': fail,
        'unsupported-callback': fail,
        'before-interactive-callback': () => ask(true),
        'after-interactive-callback': () => ask(false),
      }) ?? null;
    if (!widget) fail();
  }

  /**
   * Gets a pass ready, with the widget in `element`. Called once someone uses the form, so that pressing
   * its button doesn't wait.
   */
  function start(element: HTMLElement | null) {
    if (!siteKey || !element) return settle(null);
    if (!started) {
      started = true;
      load().then(
        (api) => {
          if (element.isConnected) draw(api, element);
        },
        () => {
          started = false;
          settle(null);
        },
      );
    } else if (done && widget) {
      done = false;
      turnstile?.reset(widget);
    }
  }

  return {
    start,

    /** What to add to the request's options: a pass nobody has used, or nothing. */
    async proof(element: HTMLElement | null): Promise<{ captchaToken?: string }> {
      if (!siteKey) return {};
      let captchaToken = pass;
      if (!captchaToken) {
        const given = new Promise<string | null>((resolve) => (waiting = resolve));
        setDeadline();
        start(element);
        captchaToken = await given;
      }
      pass = null;
      done = true;
      return captchaToken ? { captchaToken } : {};
    },

    /** The form is gone. */
    remove() {
      clearTimeout(deadline);
      if (widget) turnstile?.remove(widget);
      widget = pass = waiting = null;
      started = done = asking = false;
    },
  };
}

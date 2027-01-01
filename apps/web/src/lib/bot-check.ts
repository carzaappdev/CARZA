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
  /** Whether the form waits for the person to tick a box. Most never have to. */
  onAsk: (asking: boolean) => void;
}) {
  let element: HTMLElement | null = null;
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

  /** After a change of `waiting` or `asking`: whether the box shows, and how long the form waits. */
  function update() {
    // Not before the button is pressed: the box comes up right above it, under the finger about to press.
    onAsk(asking && waiting !== null);
    clearTimeout(deadline);
    if (waiting && !asking) deadline = setTimeout(() => settle(null), PATIENCE_MS);
  }

  function ask(value: boolean) {
    asking = value;
    update();
  }

  /** The widget has finished: with a pass, or without one. */
  function finish(value: string | null) {
    if (!value) done = true;
    if (asking) ask(false);
    settle(value);
    return true; // an error is dealt with: Turnstile needn't write it to the console
  }

  function draw(api: Turnstile, place: HTMLElement) {
    // A widget that fills the row is 300 px wide at least; `compact` fits the smallest phones.
    const room = place.closest('form')?.clientWidth ?? 0;
    turnstile = api;
    widget =
      api.render(place, {
        sitekey: siteKey,
        appearance: 'interaction-only',
        size: room < 300 ? 'compact' : 'flexible',
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
        'response-field': false,
        callback: finish,
        'expired-callback': () => void (pass = null), // it gets a new one by itself
        'error-callback': () => finish(null),
        'unsupported-callback': () => finish(null),
        'before-interactive-callback': () => ask(true),
        'after-interactive-callback': () => ask(false),
      }) ?? null;
    if (!widget) finish(null);
  }

  /** Gets a pass ready. Called once someone uses the form, so that pressing its button doesn't wait. */
  function start() {
    if (!siteKey || !element) return settle(null);
    if (!started) {
      const place = element;
      started = true;
      load().then(
        (api) => {
          if (element === place) draw(api, place);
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

    /** Where the widget goes: a `ref` for an element of the form, which takes the check away with it. */
    place(node: HTMLElement | null) {
      element = node;
      return () => {
        if (asking) ask(false);
        clearTimeout(deadline);
        if (widget) turnstile?.remove(widget);
        element = widget = pass = waiting = null;
        started = done = false;
      };
    },

    /** What to add to the request's options: a pass nobody has used, or nothing. */
    async proof(): Promise<{ captchaToken?: string }> {
      if (!siteKey) return {};
      let captchaToken = pass;
      if (!captchaToken) {
        settle(null); // one at a time: a request that is still waiting goes without
        const given = new Promise<string | null>((resolve) => (waiting = resolve));
        update();
        start();
        captchaToken = await given;
      }
      // Waited in vain: the check may still be running, and the next try goes on waiting for it.
      if (!captchaToken) return {};
      pass = null;
      done = true;
      return { captchaToken };
    },
  };
}

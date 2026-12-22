'use client';

import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { useTheme } from 'next-themes';
import { emailSchema } from '@carza/shared';
import { SignInForm } from '@/components/auth/sign-in-form';
import { Wordmark } from '@/components/brand/wordmark';
import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import { CookieNotice } from '@/components/legal/cookie-notice';
import { LEGAL_LINKS } from '@/components/legal/legal';
import { useHydrated } from '@/components/theme/theme-toggle';
import { handOffEmail } from '@/lib/email-handoff';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { BusinessLoginForm } from './business-login-panel';
import { face, paintDarkLogo, play, rest } from './ignition-motion';
import s from './welcome.module.css';

type Screen = 'welcome' | 'ignition' | 'signin' | 'join' | 'business';
type Providers = ComponentProps<typeof SignInForm>['providers'];

// Each screen past START has an entry in the browser's history, marked with this key, so the phone's
// Back (and the browser's) steps back through them as the on-screen Back does: the kit's back(), which
// it leaves to the app to call.
const ENTRY = 'carzaWelcome';
const IN_HISTORY: readonly Screen[] = ['signin', 'join', 'business'];
const screenOf = (state: unknown) =>
  IN_HISTORY.find((screen) => screen === (state as Record<string, unknown> | null)?.[ENTRY]);

// The kit's own icons.
const PATHS = {
  briefcase:
    'M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM3 11q9 4 18 0M12 12v2.5',
  sun: 'M16.2 12a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 1 1 8.4 0ZM12 1.5v2.2M12 20.3v2.2M1.5 12h2.2M20.3 12h2.2M4.57 4.57l1.56 1.56m11.74 11.74 1.56 1.56M4.57 19.43l1.56-1.56M17.87 6.13l1.56-1.56',
  moon: 'M20.98 14.1A9.5 9.5 0 0 1 9.9 3.02a9.28 9.28 0 1 0 11.08 11.08Z',
  close: 'm6 6 12 12M6 18 18 6',
  back: 'm15 5-7 7 7 7',
  mail: 'M5 4.5h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3Zm-2 1.5 7.3 5.8a2.7 2.7 0 0 0 3.4 0L21 6',
} as const;

function Icon({ name, className }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      className={className ? `${s.icon} ${className}` : s.icon}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

// The logo is 65.6% of the screen's column, which is 500px at most.
const LOGO_SIZES = '(max-width: 500px) 66vw, 330px';

/**
 * The first welcome screen, from the owner's approved design (Carza_Ignition, 2026-12-21): the logo,
 * "CARS · CULTURE · COMMUNITY", a sun/moon switch and the red "Tap to START" dial, and nothing else.
 * START plays the kit's press, red sweep and iris (ignition-motion.ts), then opens Sign in. Sign in has
 * the email and the password together, Keep me signed in and Google (the owner's answers the same day:
 * the kit's own sign-in asks for an email only), then Join Carza | Business Login and Browse as guest.
 * Join Carza asks for an email and opens the Join page with it filled in; Business Login opens the
 * kit's sheet (Dealer, Service or Parts and a work email), which opens that kind's login page. Every
 * check of who may do what stays on those pages: nothing here signs anyone in but the form itself.
 */
export function Welcome({ providers }: { providers?: Providers }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  // The theme is only known in the browser, so the switch is named for it once the page has loaded.
  const shown = useHydrated() ? resolvedTheme : undefined;
  const [screen, setScreen] = useState<Screen>('welcome');
  // Off to another page (Join, a business login, Browse as guest): the screen waits, locked, until
  // that page opens.
  const [pending, startLeaving] = useTransition();
  const root = useRef<HTMLElement>(null);
  const display = useRef<HTMLDivElement>(null);
  const home = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const dial = useRef<HTMLCanvasElement>(null);
  const cap = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLElement>(null);
  const joinButton = useRef<HTMLButtonElement>(null);
  const businessButton = useRef<HTMLButtonElement>(null);
  const cancelMotion = useRef<(() => void) | undefined>(undefined);
  // The member's address, carried between Sign in and Join and kept while Business login is open.
  const [memberEmail, setMemberEmail] = useState('');
  // "Keep me signed in", held here so a visit to Join or Business login doesn't tick it again.
  const [keep, setKeep] = useState(true);
  // Where Back lands focus: START at home, or the button that opened Join or Business login.
  const backTo = useRef<'start' | 'join' | 'business' | null>(null);

  // The dial at rest, in the theme on show.
  useEffect(() => {
    const ctx = dial.current?.getContext('2d');
    if (!ctx || !resolvedTheme) return;
    ctx.setTransform(3, 0, 0, 3, 0, 0);
    ctx.clearRect(0, 0, 300, 300);
    rest(ctx, { x: 150, y: 150, r: 78, dark: resolvedTheme === 'dark' });
  }, [resolvedTheme]);

  // The red cap, in the app's Inter once it has loaded.
  useEffect(() => {
    const canvas = cap.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const font = getComputedStyle(canvas).fontFamily || 'sans-serif';
    const draw = () => {
      ctx.clearRect(0, 0, 624, 624);
      face(ctx, { x: 312, y: 312, r: 312, font });
    };
    draw();
    let live = true;
    const redraw = () => {
      if (live) draw();
    };
    document.fonts?.load(`700 26px ${font}`).then(redraw, redraw);
    return () => {
      live = false;
    };
  }, []);

  // Focus follows the screen (the kit's rules): the screen itself while START plays, so Escape still
  // works; into a form as it opens, unless a field already has it; and, after Back, to START or to
  // the button that opened Join or Business login.
  useEffect(() => {
    const target = { start, join: joinButton, business: businessButton }[backTo.current ?? 'start'];
    const returned = backTo.current !== null;
    backTo.current = null;
    if (returned && target.current) target.current.focus({ preventScroll: true });
    else if (screen === 'ignition') root.current?.focus({ preventScroll: true });
    else if (panel.current && !panel.current.contains(document.activeElement))
      panel.current.focus({ preventScroll: true });
  }, [screen]);

  // The phone's Back, the browser's Back and Forward, and coming back to this page from the next
  // one: the screen that history entry is for.
  const followHistory = useEffectEvent((state: unknown) => moveTo(screenOf(state) ?? 'welcome'));
  useEffect(() => {
    const onPop = (event: PopStateEvent) => followHistory(event.state);
    window.addEventListener('popstate', onPop);
    if (screenOf(window.history.state)) followHistory(window.history.state);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => () => cancelMotion.current?.(), []);

  const emailOnScreen = () =>
    display.current?.querySelector<HTMLInputElement>('input[name="email"]')?.value.trim() ?? '';

  // Every move between screens. Sign in and Join share the member's address; Business login starts
  // with an empty work email and leaves the member's as it was; going home forgets it (the kit's
  // rules). `forward` adds the new screen to the history; the history's own moves don't.
  function moveTo(to: Screen, forward = false) {
    if (to === screen) return;
    if (screen === 'signin' || screen === 'join') setMemberEmail(emailOnScreen());
    if (to === 'welcome') {
      setMemberEmail('');
      backTo.current = 'start';
    } else if (to === 'signin' && (screen === 'join' || screen === 'business')) {
      backTo.current = screen;
    }
    cancelMotion.current?.();
    cancelMotion.current = undefined;
    if (forward) window.history.pushState({ [ENTRY]: to }, '');
    setScreen(to);
  }

  // The on-screen Back and Escape: Join or Business login to Sign in, Sign in (or START playing) to
  // START. A screen with its own entry goes back through the history, so the phone's Back and these
  // stay in step.
  function back() {
    if (pending || screen === 'welcome') return;
    if (screenOf(window.history.state) === screen) window.history.back();
    else moveTo(screen === 'join' || screen === 'business' ? 'signin' : 'welcome');
  }

  function leave(href: Route) {
    startLeaving(() => router.push(href));
  }

  function ignite() {
    if (screen !== 'welcome' || !display.current || !home.current || !start.current || !cap.current)
      return;
    setScreen('ignition');
    cancelMotion.current = play({
      display: display.current,
      home: home.current,
      button: start.current,
      face: cap.current,
      dark: resolvedTheme === 'dark',
      className: s.motion ?? '',
      // In the frame the iris ends in: no frame of START may show between the two.
      finish: () => flushSync(() => moveTo('signin', true)),
    });
  }

  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || screen === 'welcome') return;
    event.preventDefault();
    back();
  }

  const dark = resolvedTheme === 'dark';
  const title = screen === 'join' ? 'Join Carza' : 'Sign in';

  return (
    <section
      ref={root}
      data-welcome
      data-screen={screen}
      aria-label="Carza"
      tabIndex={-1}
      className={s.root}
      onKeyDown={keydown}
    >
      <div ref={display} className={s.display}>
        <div ref={home} className={s.home} inert={screen !== 'welcome'}>
          <Mark className={s.mark} heading />
          <p className={s.tagline}>
            CARS{'\u2002·\u2002'}CULTURE{'\u2002·\u2002'}COMMUNITY
          </p>
          <div className={s.actions}>
            <button
              type="button"
              className={s.theme}
              aria-label={
                shown
                  ? shown === 'dark'
                    ? 'Switch to light mode'
                    : 'Switch to dark mode'
                  : 'Switch between light and dark'
              }
              onClick={() => setTheme(dark ? 'light' : 'dark')}
            >
              <Icon name="moon" className={s.moon} />
              <Icon name="sun" className={s.sun} />
            </button>
            <button
              ref={start}
              type="button"
              className={s.start}
              aria-label="Tap to START"
              aria-haspopup="dialog"
              onClick={ignite}
            >
              <canvas ref={dial} className={s.dial} width={900} height={900} aria-hidden="true" />
              <span className={s.bezel}>
                <Image
                  src="/brand/ignition-pearl.webp"
                  alt=""
                  width={660}
                  height={660}
                  unoptimized
                  loading="eager"
                  draggable={false}
                  className={s.pearl}
                />
                <Image
                  src="/brand/ignition-graphite.webp"
                  alt=""
                  width={660}
                  height={660}
                  unoptimized
                  loading="eager"
                  draggable={false}
                  className={s.graphite}
                />
                <canvas ref={cap} className={s.cap} width={624} height={624} aria-hidden="true" />
              </span>
            </button>
          </div>
          {screen === 'welcome' ? (
            <div className={s.notice}>
              <CookieNotice welcome />
            </div>
          ) : null}
        </div>

        {screen === 'signin' || screen === 'join' ? (
          <section
            ref={panel}
            className={s.page}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
          >
            <div className={s.pageInner}>
              <button
                type="button"
                className={s.back}
                aria-label={screen === 'join' ? 'Back to sign in' : 'Back to welcome'}
                disabled={pending}
                onClick={back}
              >
                <Icon name="back" />
              </button>
              <Mark className={s.pageMark} />
              <h2 className={s.title}>{title}</h2>
              <div className={s.body}>
                {screen === 'signin' ? (
                  <>
                    <div className={s.signin}>
                      <SignInForm
                        next="/"
                        initialMessage={null}
                        providers={providers}
                        defaultEmail={memberEmail}
                        keep={keep}
                        onKeepChange={setKeep}
                      />
                    </div>
                    <div className={s.options} role="group" aria-label="Other ways to enter Carza">
                      <div className={s.track}>
                        <button
                          ref={joinButton}
                          type="button"
                          className={s.join}
                          onClick={() => moveTo('join', true)}
                        >
                          Join Carza
                        </button>
                        {FULL_EXPERIENCE ? (
                          <button
                            ref={businessButton}
                            type="button"
                            className={s.business}
                            onClick={() => moveTo('business', true)}
                          >
                            <Icon name="briefcase" />
                            Business Login
                          </button>
                        ) : null}
                      </div>
                      {FULL_EXPERIENCE ? (
                        <button
                          type="button"
                          className={s.guest}
                          disabled={pending}
                          onClick={() => leave(LOOK_AROUND_HREF)}
                        >
                          Browse as guest
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <JoinForm
                    initial={memberEmail}
                    pending={pending}
                    onContinue={(email) => {
                      handOffEmail(email, '/sign-up');
                      leave('/sign-up');
                    }}
                    onSignIn={back}
                  />
                )}
              </div>
              {/* The policies, as at the foot of the sign-in pages. */}
              <nav aria-label="Policies" className={s.policies}>
                {LEGAL_LINKS.map((l) => (
                  <Link key={l.href} href={l.href}>
                    {l.label}
                  </Link>
                ))}
              </nav>
            </div>
          </section>
        ) : null}

        {screen === 'business' ? (
          <div className={s.sheetLayer}>
            <section
              ref={panel}
              className={s.sheet}
              role="dialog"
              aria-modal="true"
              aria-label="Business login"
              tabIndex={-1}
            >
              <h2 className={s.sheetTitle}>Business login</h2>
              <button
                type="button"
                className={s.close}
                aria-label="Close business login"
                disabled={pending}
                onClick={back}
              >
                <Icon name="close" />
              </button>
              <BusinessLoginForm pending={pending} onContinue={leave} />
            </section>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The official logo. White on black looks heavier, so in dark mode it is the same file optically
 * thinned (the kit's paintDarkLogo), drawn over it; until that is drawn, the file itself shows. The
 * START screen and Sign in draw it alike, so it doesn't change weight between them.
 */
function Mark({ className, heading = false }: { className?: string; heading?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const optical = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = optical.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let live = true;
    const image = new window.Image();
    image.onload = () => {
      if (!live) return;
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      paintDarkLogo(ctx, image);
      box.current?.setAttribute('data-optical', '');
    };
    image.src = '/brand/carza-logo-white.png';
    return () => {
      live = false;
    };
  }, []);

  return (
    <div ref={box} className={className}>
      <Wordmark as={heading ? 'h1' : 'span'} size={s.logo} sizes={LOGO_SIZES} priority={heading} />
      <canvas ref={optical} className={s.optical} aria-hidden="true" />
    </div>
  );
}

/**
 * Join Carza, as the kit draws it: an email, then the Join page with it filled in, where the name,
 * username, password and the 18+ box are.
 */
function JoinForm({
  initial,
  pending,
  onContinue,
  onSignIn,
}: {
  initial: string;
  pending: boolean;
  onContinue: (email: string) => void;
  onSignIn: () => void;
}) {
  const errorId = useId();
  const [error, setError] = useState('');

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = event.currentTarget.elements.namedItem('email');
    if (!(input instanceof HTMLInputElement)) return;
    input.value = input.value.trim();
    if (!emailSchema.safeParse(input.value).success) {
      setError('Enter a valid email address.');
      input.focus();
      return;
    }
    onContinue(input.value);
  }

  return (
    <form method="post" className={s.joinForm} onSubmit={onSubmit} noValidate aria-busy={pending}>
      <label className={s.label}>
        Email address
        <span className={s.inputWrap}>
          <Icon name="mail" />
          <input
            name="email"
            type="email"
            defaultValue={initial}
            maxLength={254}
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            readOnly={pending}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={() => setError('')}
            className={s.input}
          />
        </span>
      </label>
      {error ? (
        <p id={errorId} className={s.error} role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className={s.primary} disabled={pending}>
        {pending ? 'Continuing…' : 'Continue'}
      </button>
      <p className={s.switch}>
        Already a member?{' '}
        <button type="button" onClick={onSignIn} disabled={pending}>
          Sign in
        </button>
      </p>
    </form>
  );
}

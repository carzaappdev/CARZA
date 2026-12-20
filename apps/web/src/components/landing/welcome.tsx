'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useTheme } from 'next-themes';
import { Wordmark } from '@/components/brand/wordmark';
import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import { CookieNotice } from '@/components/legal/cookie-notice';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { BusinessLoginForm } from './business-login-panel';
import s from './welcome.module.css';

// How wide the logo comes out (welcome.module.css: 67.7% of the column, at most 352px).
const LOGO_SIZES = '(max-width: 520px) 68vw, 352px';

type Sheet = 'more' | 'appearance' | 'business';
const TITLES: Record<Sheet, string> = {
  more: 'More options',
  appearance: 'Appearance',
  business: 'Business login',
};
const THEMES = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;

/**
 * The first welcome screen, from the owner's approved design (Carza_Welcome_Minimal, 2026-12-20):
 * Business Login and More options at the top, the logo and "Cars · Culture · Community", and a panel
 * at the foot with Join Carza over Browse as guest and Sign in. More options holds Appearance (System,
 * Light and Dark, kept as Settings keeps them) and Privacy. Business Login opens a sheet with Dealer,
 * Service or Parts and a work email, which goes on to that kind's own login page; every check of who
 * may do what stays there.
 */
export function Welcome() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [pending, setPending] = useState(false);
  const { theme, setTheme } = useTheme();

  // Closed whenever the screen goes away, so a page kept for later never holds the rest inert.
  useEffect(() => {
    const open = dialog.current;
    return () => open?.close();
  }, []);

  function show(next: Sheet) {
    setSheet(next);
    if (!dialog.current?.open) dialog.current?.showModal();
    // The heading takes focus, so a screen reader starts at the sheet's name.
    requestAnimationFrame(() =>
      dialog.current?.querySelector('h2')?.focus({ preventScroll: true }),
    );
  }

  // A tap on the dimmed screen around the sheet closes it, as Close does.
  function outside(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget && !pending) dialog.current?.close();
  }

  return (
    <div data-welcome data-sheet={sheet ?? undefined} className={s.root}>
      <div className={s.home}>
        <header className={s.header}>
          {FULL_EXPERIENCE ? (
            <button
              type="button"
              className={s.control}
              aria-haspopup="dialog"
              onClick={() => show('business')}
            >
              <span className={s.biz}>
                <svg viewBox="0 0 24 24" aria-hidden focusable="false">
                  <path d="M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM3 11q9 4 18 0M12 12v2.5" />
                </svg>
                Business Login
              </span>
            </button>
          ) : null}
          <button
            type="button"
            className={cn(s.control, s.more)}
            aria-label="More options"
            aria-haspopup="dialog"
            onClick={() => show('more')}
          >
            <span className={s.dots} aria-hidden>
              <i />
            </span>
          </button>
        </header>

        <div className={s.brand}>
          <Wordmark as="h1" size={s.logo} sizes={LOGO_SIZES} priority />
          <p className={s.tagline}>
            Cars{'\u2002·\u2002'}Culture{'\u2002·\u2002'}Community
          </p>
        </div>

        <div className={s.actions}>
          <Link href="/sign-up" className={s.primary}>
            Join Carza
          </Link>
          <div className={cn(s.links, !FULL_EXPERIENCE && s.single)}>
            {FULL_EXPERIENCE ? (
              <>
                <Link href={LOOK_AROUND_HREF} className={s.link}>
                  Browse as guest
                </Link>
                <span className={s.divider} aria-hidden />
              </>
            ) : null}
            <Link href="/sign-in" className={s.link}>
              Sign in
            </Link>
          </div>
          <CookieNotice welcome />
        </div>
      </div>

      <dialog
        ref={dialog}
        className={s.sheet}
        aria-label={sheet ? TITLES[sheet] : undefined}
        onClick={outside}
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
        onClose={() => {
          setSheet(null);
          setPending(false);
        }}
      >
        {sheet ? (
          <section className={s.body}>
            <div className={s.heading}>
              <h2 tabIndex={-1}>{TITLES[sheet]}</h2>
              <button
                type="button"
                className={s.close}
                aria-label={sheet === 'business' ? 'Close business login' : 'Close'}
                disabled={pending}
                onClick={() => dialog.current?.close()}
              >
                <svg viewBox="0 0 24 24" aria-hidden focusable="false">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            {sheet === 'more' ? (
              <div>
                <button type="button" className={s.option} onClick={() => show('appearance')}>
                  <svg viewBox="0 0 24 24" aria-hidden focusable="false">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" />
                  </svg>
                  Appearance
                </button>
                <Link href="/privacy" className={s.option}>
                  Privacy
                </Link>
              </div>
            ) : sheet === 'appearance' ? (
              <div>
                {THEMES.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    className={s.option}
                    aria-pressed={(theme ?? 'system') === value}
                    onClick={() => {
                      dialog.current?.close();
                      setTheme(value);
                    }}
                  >
                    {label}
                    <svg className={s.check} viewBox="0 0 24 24" aria-hidden focusable="false">
                      <path d="m5 12 4 4 10-10" />
                    </svg>
                  </button>
                ))}
              </div>
            ) : (
              <BusinessLoginForm pending={pending} onPending={setPending} />
            )}
          </section>
        ) : null}
      </dialog>
    </div>
  );
}

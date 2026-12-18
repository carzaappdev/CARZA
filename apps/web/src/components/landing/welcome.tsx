import type { Route } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/brand/wordmark';
import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import { CookieNotice } from '@/components/legal/cookie-notice';
import { AppearanceMenu } from '@/components/theme/theme-toggle';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BUSINESS_DOORS, OPEN_DOORS } from '@/lib/business-doors';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import s from './welcome.module.css';

/**
 * The first welcome screen, from the owner's approved Showroom design (2026-12-18): the appearance
 * button and Sign in at the top, the logo, the orange McLaren in a white studio (light) or a black one
 * (dark), Join Carza, Continue as guest, and Business login · Privacy. Each is Carza's own: the
 * appearance choices are Settings', the guest goes to Community, and Business login lists the Dealer,
 * Service and Parts logins, here and nowhere else in the app.
 */
export function Welcome() {
  return (
    <div data-welcome className={s.root}>
      <div className={s.screen}>
        <div className={s.hero}>
          <div className={s.top}>
            <AppearanceMenu className={cn(s.btn, s.appearance)}>
              <svg className={s.moon} viewBox="0 0 24 24" aria-hidden focusable="false">
                <path d="M20.98 14.1A9.5 9.5 0 0 1 9.9 3.02a9.28 9.28 0 1 0 11.08 11.08Z" />
              </svg>
              <svg className={s.sun} viewBox="0 0 24 24" aria-hidden focusable="false">
                <circle cx="12" cy="12" r="4.2" />
                <path d="M12 1.5v2.2M12 20.3v2.2M1.5 12h2.2M20.3 12h2.2M4.57 4.57l1.56 1.56m11.74 11.74 1.56 1.56M4.57 19.43l1.56-1.56M17.87 6.13l1.56-1.56" />
              </svg>
            </AppearanceMenu>
            <Link href="/sign-in" className={cn(s.btn, s.signIn)}>
              Sign in
            </Link>
          </div>
          <div className={s.art}>
            <div className={s.brand}>
              {/* 66% of the column as the design has it (734 × 132, so 11.87% high), at the screen's
                  90% (welcome.module.css). */}
              <Wordmark
                as="h1"
                size="h-[calc(11.87cqw*var(--z))]"
                sizes="(max-width: 500px) 60vw, 300px"
                priority
              />
              <p className={s.tagline}>
                Cars <b aria-hidden>·</b> Culture <b aria-hidden>·</b> Community
              </p>
            </div>
            <div className={s.shot} role="img" aria-label="Orange McLaren in profile" />
          </div>
        </div>
        <div className={s.actions}>
          <Link href="/sign-up" className={cn(s.btn, s.join)}>
            Join Carza
          </Link>
          {FULL_EXPERIENCE ? (
            <Link href={LOOK_AROUND_HREF} className={cn(s.btn, s.guest)}>
              Continue as guest
            </Link>
          ) : null}
        </div>
        <CookieNotice welcome />
        <div className={s.footer}>
          {FULL_EXPERIENCE ? (
            <>
              <BusinessLogin />
              <i aria-hidden />
            </>
          ) : null}
          <Link href="/privacy" className={s.btn}>
            Privacy
          </Link>
        </div>
      </div>
    </div>
  );
}

/** The Dealer, Service and Parts logins: on this first screen and nowhere else in the app. */
function BusinessLogin() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={s.btn}>Business login</DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="z-[60] w-48">
        {OPEN_DOORS.map((door) => (
          <DropdownMenuItem key={door} asChild>
            <Link href={`${BUSINESS_DOORS[door].area}/login` as Route}>
              {BUSINESS_DOORS[door].login}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

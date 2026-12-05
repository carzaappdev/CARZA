import type { Route } from 'next';
import Link from 'next/link';
import {
  ArrowRightIcon,
  BellRingIcon,
  CalendarDaysIcon,
  CarFrontIcon,
  ClapperboardIcon,
  MapPinIcon,
  MessagesSquareIcon,
  SparklesIcon,
  UserPlusIcon,
  type LucideIcon,
} from 'lucide-react';
import { getFoundingSpotsLeft } from '@carza/db';
import { CarzaLogo, CarzaMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/server';

/** Logged-out visitors land here; "Look around" opens the feed itself. */
export const LOOK_AROUND_HREF = '/?feed=for-you' as Route;

const TABS: { Icon: LucideIcon; name: string; line: string; points: string[] }[] = [
  {
    Icon: MessagesSquareIcon,
    name: 'Feed',
    line: 'Post your build, your drive, your Saturday.',
    points: [
      'Photo posts, replies and likes',
      'Follow the people who make your scene',
      '#tags and @mentions to find your crowd',
    ],
  },
  {
    Icon: ClapperboardIcon,
    name: 'Reels',
    line: 'Short vertical car videos. Swipe for the next one.',
    points: [
      'Cold starts, launches, walkarounds',
      'The next reel is loaded before you swipe',
      'Comments right on the video',
    ],
  },
  {
    Icon: CalendarDaysIcon,
    name: 'Events',
    line: 'Host a meet, cruise or show in a minute.',
    points: [
      'Meets near you, sorted by distance',
      'RSVP and add it to your calendar',
      'See which friends are going',
    ],
  },
];

const MORE: { Icon: LucideIcon; title: string; body: string }[] = [
  {
    Icon: CarFrontIcon,
    title: 'Your garage is your profile',
    body: 'Add the cars you drive and the ones you’re building. People follow you for the car, then stay for you.',
  },
  {
    Icon: MapPinIcon,
    title: 'Built around where you are',
    body: 'Set your home ZIP once. Carza shows the meets, cruises and people near you first.',
  },
  {
    Icon: BellRingIcon,
    title: 'Never miss the meet',
    body: 'Get a heads-up when someone follows you, replies, or an event you’re going to is about to start.',
  },
];

/** Spotlight + floor glow, shared with the sign-in panel. */
const SPOTLIGHT =
  'radial-gradient(90% 40% at 50% 62%, oklch(0.58 0.19 262 / 0.38), transparent 70%), radial-gradient(50% 8% at 50% 70%, rgba(255,255,255,0.14), transparent 75%)';

export async function Landing() {
  const spotsLeft = await getFoundingSpotsLeft(await createClient()).catch(() => null);
  const spotsLine =
    spotsLeft === null
      ? 'Join the founding 1,000'
      : spotsLeft > 0
        ? `${spotsLeft.toLocaleString('en-US')} of 1,000 founding spots left`
        : null;

  return (
    <div className="flex flex-col">
      <h1 className="sr-only">Carza: your local car scene</h1>

      {/* Hero: one full screen on a phone, like a showroom at night. */}
      <section className="bg-brand-ink relative isolate overflow-hidden text-white">
        <div aria-hidden className="absolute inset-0 -z-10" style={{ background: SPOTLIGHT }} />
        <div className="mx-auto flex min-h-[calc(100svh-7.5rem)] max-w-5xl flex-col px-5 pt-5 pb-5 sm:min-h-0 sm:items-center sm:px-6 sm:pt-16 sm:pb-20 sm:text-center">
          {spotsLine ? (
            <Link
              href="/sign-up"
              className="inline-flex items-center gap-1.5 self-start rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-white/90 ring-1 ring-white/15 transition-colors hover:bg-white/15 sm:self-center"
            >
              <SparklesIcon className="size-3.5 text-amber-300" aria-hidden />
              {spotsLine}
            </Link>
          ) : null}

          <p className="font-display mt-5 text-[2.5rem] leading-[1.03] font-bold tracking-tight sm:text-6xl lg:text-7xl">
            Your local
            <br />
            <span className="text-primary">car scene,</span>
            <br />
            all in one place.
          </p>
          <p className="mt-4 max-w-xl text-base text-white/70 sm:text-lg">
            Share your ride, swipe through car reels and find the meets, cruises and shows happening
            near you.
          </p>

          <div className="relative my-auto w-full max-w-[620px] py-4 sm:order-last sm:my-0 sm:pt-14 sm:pb-0">
            <CarzaMark
              tone="dark"
              sizes="620px"
              className="h-auto w-full drop-shadow-[0_0_40px_rgba(255,255,255,0.18)]"
            />
          </div>

          <div className="flex w-full flex-col items-center gap-3 sm:mt-8 sm:w-auto">
            <Link
              href="/sign-up"
              className="group focus-visible:ring-ring flex h-16 w-full items-center rounded-full bg-white/10 p-1.5 ring-1 ring-white/15 backdrop-blur outline-none hover:bg-white/15 focus-visible:ring-[3px] sm:w-80"
            >
              <span className="flex-1 pl-13 text-center text-base font-semibold">Join Carza</span>
              <span className="bg-primary grid size-13 place-items-center rounded-full transition-transform group-hover:translate-x-0.5">
                <ArrowRightIcon className="size-5" aria-hidden />
              </span>
            </Link>
            <Link
              href={LOOK_AROUND_HREF}
              className="text-sm font-semibold text-white/75 underline-offset-4 hover:text-white hover:underline"
            >
              Look around first
            </Link>
          </div>
        </div>
      </section>

      {/* The three tabs */}
      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Three tabs. Everything car.
          </h2>
          <p className="text-muted-foreground mt-3 text-base sm:text-lg">
            No clutter. Just your people, their cars and where they’ll be this weekend.
          </p>
        </div>
        <ul className="mt-12 grid gap-4 md:grid-cols-3">
          {TABS.map(({ Icon, name, line, points }) => (
            <li
              key={name}
              className="bg-card ring-border flex flex-col gap-4 rounded-2xl p-6 ring-1"
            >
              <span className="bg-primary text-primary-foreground grid size-11 place-items-center rounded-xl">
                <Icon className="size-5" aria-hidden />
              </span>
              <div>
                <h3 className="font-display text-xl font-bold">{name}</h3>
                <p className="mt-1 text-[15px] font-medium">{line}</p>
              </div>
              <ul className="text-muted-foreground flex flex-col gap-2 text-sm">
                {points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <span
                      aria-hidden
                      className="bg-foreground/40 mt-2 size-1 shrink-0 rounded-full"
                    />
                    {p}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      {/* Garage, local, notifications */}
      <section className="bg-muted/50 border-y">
        <ul className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-3 md:py-20">
          {MORE.map(({ Icon, title, body }) => (
            <li key={title} className="flex flex-col gap-3">
              <Icon className="size-6" aria-hidden />
              <h3 className="font-display text-lg font-bold">{title}</h3>
              <p className="text-muted-foreground text-[15px] leading-relaxed">{body}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Founding 1,000 */}
      <section className="mx-auto w-full max-w-3xl px-4 py-16 text-center sm:px-6 sm:py-24">
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-3 py-1.5 text-sm font-semibold text-amber-700 ring-1 ring-amber-500/25 dark:text-amber-300">
          <SparklesIcon className="size-4" aria-hidden />
          Founding member #1–1,000
        </span>
        <h2 className="font-display mt-6 text-3xl font-bold tracking-tight sm:text-4xl">
          Be one of the first 1,000.
        </h2>
        <p className="text-muted-foreground mx-auto mt-4 max-w-xl text-base sm:text-lg">
          The first 1,000 people to join get a numbered founding badge on their profile, for good.
          Share your invite link and everyone who joins through it follows you from day one.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button asChild size="lg" className="h-12 rounded-full px-8 text-base font-semibold">
            <Link href="/sign-up">
              <UserPlusIcon aria-hidden />
              Claim your number
            </Link>
          </Button>
          {spotsLeft ? (
            <p className="text-muted-foreground text-sm">
              {spotsLeft.toLocaleString('en-US')} spots left
            </p>
          ) : null}
        </div>
      </section>

      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-4 py-8 text-sm sm:flex-row sm:justify-between sm:px-6">
          <CarzaLogo size="sm" />
          <nav aria-label="Footer" className="flex gap-5">
            <Link href={LOOK_AROUND_HREF} className="hover:text-foreground">
              Feed
            </Link>
            <Link href="/reels" className="hover:text-foreground">
              Reels
            </Link>
            <Link href="/events" className="hover:text-foreground">
              Events
            </Link>
            <Link href="/sign-in" className="hover:text-foreground">
              Sign in
            </Link>
          </nav>
          <p>© {new Date().getFullYear()} Carza</p>
        </div>
      </footer>
    </div>
  );
}

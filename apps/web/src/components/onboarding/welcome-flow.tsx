'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import {
  ArrowRightIcon,
  CarFrontIcon,
  CircleCheckIcon,
  ClapperboardIcon,
  Loader2Icon,
  LocateFixedIcon,
  MapPinIcon,
  SparklesIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import type { GarageCar, SuggestedPerson } from '@carza/db';
import {
  favoriteBrandsSchema,
  interestsSchema,
  type FavoriteBrandId,
  type Interest,
} from '@carza/shared';
import { FollowButton } from '@/components/feed/follow-button';
import { UserAvatar } from '@/components/feed/user-avatar';
import { GarageEditor, type Catalog } from '@/components/garage/garage-editor';
import { Button } from '@/components/ui/button';
import {
  completeOnboarding,
  loadSuggestedFollows,
  nearestZip,
  setHomeZip,
} from '@/lib/actions/garage';
import { Wordmark } from '@/components/brand/wordmark';
import { ChooseUsername } from './choose-username';
import { FavoriteBrands } from './favorite-brands';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/browser';
import { cn } from '@/lib/utils';

const CTA = 'bg-foreground text-background hover:bg-foreground/90 h-14 rounded-full text-base';

const INTEREST_OPTIONS: { id: Interest; Icon: LucideIcon; title: string; line: string }[] = [
  {
    id: 'cars',
    Icon: CarFrontIcon,
    title: 'Cars',
    line: 'Discover cars and the builds behind them.',
  },
  {
    id: 'culture',
    Icon: ClapperboardIcon,
    title: 'Culture',
    line: 'Reels, builds, stories and more.',
  },
  {
    id: 'community',
    Icon: UsersIcon,
    title: 'Community',
    line: 'Local meets, cruises and events.',
  },
];

const STEPS = [
  'What brings you here',
  'Favorite brands',
  'Where you drive',
  'What you drive',
  'Who to follow',
  'Your username',
] as const;
/** Last in the list, first in the flow, and only for someone who hasn't chosen a username. */
const USERNAME = 5;

/**
 * Which steps run, by their index in STEPS. The launch app runs all five. The full experience is
 * Interests → Favorite Brands → Where you drive → My Garage → Community: people to follow is skipped
 * there. Where you drive is where Carza asks for the member's location (Mahdy, 2026-12-12: asked when
 * they join), so that dealers, shops and meets near them come first. Only the full experience has
 * "Use my location" and says so: the launch app's step is as it was.
 */
const FLOW = FULL_EXPERIENCE ? [0, 1, 2, 3] : [0, 1, 2, 3, 4];

export function WelcomeFlow({
  username,
  garage,
  catalog,
  postalCode,
  interests: initialInterests,
  favoriteBrands: initialBrands,
}: {
  /** The username made up for someone who hasn't chosen one. Null once they have. */
  username: string | null;
  garage: GarageCar[];
  catalog: Catalog;
  postalCode: string;
  /** Already saved with the account, if setup was started before. */
  interests: Interest[];
  favoriteBrands: FavoriteBrandId[];
}) {
  const router = useRouter();
  // Fixed for this visit: saving a username refreshes the page's data, and the steps mustn't shift.
  const [flow] = useState(() => (username === null ? FLOW : [USERNAME, ...FLOW]));
  const [step, setStep] = useState(flow[0] ?? 0);
  const [zip, setZip] = useState(postalCode);
  // "Use my location": the place the device's position came to, or why it didn't come to one.
  const [located, setLocated] = useState<{ place?: string; error?: string } | null>(null);
  const [locating, setLocating] = useState(false);
  // How many times the ZIP code has been typed in: an answer that comes back after the member has
  // typed their own is theirs to ignore.
  const typed = useRef(0);
  const [interests, setInterests] = useState<Interest[]>(initialInterests);
  const [favoriteBrands, setFavoriteBrands] = useState(initialBrands);

  function saveBrands(picked: FavoriteBrandId[] | null) {
    if (!picked) return setStep(2);
    const parsed = favoriteBrandsSchema.safeParse(picked);
    if (!parsed.success) return;
    setFavoriteBrands(parsed.data);
    startTransition(async () => {
      await createClient().auth.updateUser({ data: { favorite_brands: parsed.data } });
      setStep(2);
    });
  }

  function saveInterests() {
    const parsed = interestsSchema.safeParse(interests);
    if (!parsed.success) return;
    startTransition(async () => {
      // Kept with the account. Not worth stopping setup over if it fails to save.
      await createClient().auth.updateUser({ data: { interests: parsed.data } });
      setStep(1);
    });
  }
  const [people, setPeople] = useState<SuggestedPerson[] | null>(null);
  const [pending, startTransition] = useTransition();

  function goToFollows() {
    // The full experience ends setup after the garage step and goes straight to Community.
    if (FULL_EXPERIENCE) return finish();
    setStep(4);
    startTransition(async () => {
      const result = await loadSuggestedFollows();
      setPeople(result.ok ? result.data : []);
    });
  }

  function locate() {
    const sorry = 'We couldn’t get your location. Enter your ZIP code instead.';
    if (!('geolocation' in navigator)) return setLocated({ error: sorry });
    setLocating(true);
    setLocated(null);
    const asked = typed.current;
    // The phone asks whether Carza may use its location here.
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // About a kilometre is all the nearest ZIP code needs, so that is all that leaves the phone.
        const position = { lat: +coords.latitude.toFixed(2), lng: +coords.longitude.toFixed(2) };
        nearestZip(position)
          .then((result) => {
            if (typed.current !== asked) return;
            if (!result.ok) return setLocated({ error: result.error.message });
            setZip(result.data.postalCode);
            setLocated({ place: result.data.place });
          })
          .catch(() => setLocated({ error: sorry }))
          .finally(() => setLocating(false));
      },
      () => {
        setLocating(false);
        setLocated({ error: sorry });
      },
      { maximumAge: 10 * 60 * 1000, timeout: 10_000 },
    );
  }

  function saveZip() {
    startTransition(async () => {
      const result = await setHomeZip({ postalCode: zip });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      if (result.data.city) toast.success(`Welcome to the ${result.data.city} car scene`);
      setStep(3);
    });
  }

  function finish() {
    startTransition(async () => {
      const result = await completeOnboarding();
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      router.replace('/');
      router.refresh();
    });
  }

  const at = flow.indexOf(step);

  return (
    <div className="flex flex-col gap-7">
      <div className="flex items-center justify-between">
        <Wordmark size="h-[1.0625rem]" sizes="100px" />
        <span className="text-muted-foreground text-xs tabular-nums">
          0{at + 1} / 0{flow.length}
        </span>
      </div>
      <ol className="-mt-2 flex gap-2" aria-label="Setup progress">
        {flow.map((id, i) => (
          <li
            key={id}
            aria-current={i === at ? 'step' : undefined}
            className={cn('h-0.5 flex-1 rounded-full', i <= at ? 'bg-foreground' : 'bg-muted')}
          >
            <span className="sr-only">{STEPS[id]}</span>
          </li>
        ))}
      </ol>

      {step === USERNAME ? (
        <div className="flex flex-col gap-5">
          {/* A save that lands after its step was skipped mustn't pull anyone back to it. */}
          <ChooseUsername
            current={username ?? ''}
            cta={CTA}
            onDone={() => setStep((now) => (now === USERNAME ? 0 : now))}
          />
          <SkipButton onClick={() => setStep(0)} />
        </div>
      ) : step === 0 ? (
        <div className="flex flex-col gap-5">
          <header className="flex flex-col gap-1.5">
            <h1 className="font-display text-2xl font-bold tracking-tight">Make Carza yours.</h1>
            <p className="text-muted-foreground text-[15px]">
              What brings you here? Select what interests you most.
            </p>
          </header>
          <ul className="flex flex-col gap-3">
            {INTEREST_OPTIONS.map(({ id, Icon, title, line }) => {
              const picked = interests.includes(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={picked}
                    onClick={() =>
                      setInterests((now) => (picked ? now.filter((i) => i !== id) : [...now, id]))
                    }
                    className={cn(
                      'focus-visible:ring-ring/50 flex w-full items-center gap-4 rounded-2xl border p-4 text-left outline-none focus-visible:ring-[3px]',
                      picked ? 'border-foreground bg-muted' : 'bg-muted/40',
                    )}
                  >
                    <span className="bg-muted grid size-11 shrink-0 place-items-center rounded-xl">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{title}</span>
                      <span className="text-muted-foreground block text-sm">{line}</span>
                    </span>
                    {picked ? (
                      <CircleCheckIcon className="size-5 shrink-0" aria-hidden />
                    ) : (
                      <span
                        aria-hidden
                        className="bg-muted-foreground/60 size-4.5 shrink-0 rounded-full"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <Button
            size="lg"
            className={CTA}
            disabled={pending || !interests.length}
            onClick={saveInterests}
          >
            Continue <ArrowRightIcon aria-hidden />
          </Button>
          <SkipButton onClick={() => setStep(1)} />
        </div>
      ) : step === 1 ? (
        <FavoriteBrands initial={favoriteBrands} pending={pending} onDone={saveBrands} />
      ) : step === 2 ? (
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            saveZip();
          }}
        >
          <header className="flex flex-col gap-1.5">
            <h1 className="font-display text-2xl font-bold tracking-tight">Where do you drive?</h1>
            <p className="text-muted-foreground text-[15px]">
              {FULL_EXPERIENCE
                ? 'Carza shows you the dealers, shops and meets near you first.'
                : 'We’ll show you meets and people nearby.'}{' '}
              Only your city appears on your profile.
            </p>
          </header>
          {FULL_EXPERIENCE ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="rounded-full"
              disabled={locating}
              onClick={locate}
            >
              <LocateFixedIcon className={cn(locating && 'animate-pulse')} aria-hidden />
              {locating ? 'Finding you…' : 'Use my location'}
            </Button>
          ) : null}
          {located ? (
            <p
              role={located.error ? 'alert' : 'status'}
              className={cn('-mt-2 text-sm', located.error ? 'text-destructive' : 'font-medium')}
            >
              {located.error ?? `You’re in ${located.place}. Continue to save it.`}
            </p>
          ) : null}
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            ZIP code
            <span className="relative">
              <MapPinIcon
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2"
                aria-hidden
              />
              <input
                value={zip}
                onChange={(e) => {
                  typed.current += 1;
                  setZip(e.target.value.replace(/\D/g, '').slice(0, 5));
                  setLocated(null);
                }}
                inputMode="numeric"
                autoComplete="postal-code"
                placeholder="78701"
                className="focus-visible:ring-ring/50 h-12 w-full rounded-full border bg-transparent pr-4 pl-11 text-base outline-none focus-visible:ring-[3px]"
              />
            </span>
          </label>
          <Button type="submit" size="lg" className={CTA} disabled={pending || zip.length !== 5}>
            {pending ? 'Saving…' : 'Continue'}
          </Button>
          <SkipButton onClick={() => setStep(3)} />
        </form>
      ) : step === 3 ? (
        <div className="flex flex-col gap-5">
          <header className="flex flex-col gap-1.5">
            <h1 className="font-display text-3xl leading-tight font-bold tracking-tight">
              Your garage starts here.
            </h1>
            <p className="text-muted-foreground text-[15px]">
              Add your first vehicle to Carza. You can always add more later.
            </p>
          </header>
          <GarageEditor initial={garage} catalog={catalog} onContinue={goToFollows} />
          <SkipButton onClick={goToFollows} />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <header className="flex flex-col gap-1.5">
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Follow some car people
            </h1>
            <p className="text-muted-foreground text-[15px]">
              Their posts show up in your Following feed. You can change this anytime.
            </p>
          </header>
          {people === null ? (
            <div className="grid place-items-center py-10">
              <Loader2Icon
                className="text-muted-foreground size-6 animate-spin"
                aria-label="Loading"
              />
            </div>
          ) : people.length ? (
            <ul className="-mx-2 flex max-h-[50dvh] flex-col overflow-y-auto">
              {people.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-xl px-2 py-2.5">
                  <UserAvatar
                    name={p.display_name}
                    path={p.avatar_path}
                    badge={p.badge}
                    className="size-11"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.display_name}</span>
                    <span className="text-muted-foreground block truncate text-sm">
                      {reason(p)}
                    </span>
                  </span>
                  <FollowButton
                    userId={p.id}
                    following={false}
                    signedIn
                    className="h-9 rounded-full px-4"
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground bg-muted/50 rounded-xl px-4 py-6 text-center text-sm">
              <SparklesIcon className="mx-auto mb-2 size-5" aria-hidden />
              You’re early! Post something and the first people here will find you.
            </p>
          )}
          <Button size="lg" className={CTA} disabled={pending} onClick={finish}>
            {pending && people !== null ? 'Finishing…' : 'Start exploring'}
          </Button>
        </div>
      )}
    </div>
  );
}

function reason(p: SuggestedPerson) {
  if (p.featured) return 'Featured on Carza';
  if (p.sharedMakes > 0) return 'Drives the same make as you';
  if (p.nearby && p.city) return `Near you · ${p.city}`;
  if (p.city) return `${p.city}, ${p.region}`;
  return `@${p.username}`;
}

function SkipButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 self-center rounded-md px-2 py-1 text-sm font-medium outline-none focus-visible:ring-[3px]"
    >
      Skip for now
    </button>
  );
}

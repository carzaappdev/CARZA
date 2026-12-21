'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { LocateFixedIcon, MapPinIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { setHomeZip } from '@/lib/actions/garage';
import { LOCATION_ASKED } from '@/lib/search';
import { createClient } from '@/lib/supabase/browser';
import { cn } from '@/lib/utils';
import { useNearestZip } from './use-nearest-zip';

/**
 * "Where do you drive?" on the Marketplace, for a member with no home saved. Mahdy, 2026-12-12: the
 * members who joined before setup asked are asked once. (Claude's reading: so is anyone who skipped
 * the question in setup.) Saving a place answers it; "Not now" is kept with the account, and the
 * place can be set in Settings afterwards.
 */
export function WhereYouDrive({
  after,
}: {
  /** The id of what follows the card: keyboard focus goes there when the card goes. */
  after: string;
}) {
  const router = useRouter();
  const { zip, setZip, located, locating, locate } = useNearestZip();
  const [gone, setGone] = useState(false);
  const [pending, startTransition] = useTransition();
  if (gone) return null;

  // The button in hand is about to disappear: without this, focus falls back to the top of the page.
  const leave = () => {
    document.getElementById(after)?.focus();
    setGone(true);
  };

  const save = () =>
    startTransition(async () => {
      const result = await setHomeZip({ postalCode: zip });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(result.data.city ? `Home set to ${result.data.city}` : 'Home ZIP saved');
      leave();
      // The list starts near them from here on.
      router.refresh();
    });

  const notNow = () => {
    leave();
    // If this doesn't reach the account, the question simply comes back next time. Once it has, the
    // pages the browser is holding (this one, for Back) are fetched again without the card.
    void createClient()
      .auth.updateUser({ data: { [LOCATION_ASKED]: true } })
      .then(({ error }) => {
        if (!error) router.refresh();
      });
  };

  return (
    <section
      aria-labelledby="where-you-drive"
      className="bg-muted/50 flex flex-col gap-3 rounded-2xl border p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="where-you-drive" className="font-display text-lg font-bold tracking-tight">
          Where do you drive?
        </h2>
        <p className="text-muted-foreground text-sm">
          Carza shows you the dealers, shops and meets near you first. Only your city appears on
          your profile.
        </p>
      </div>
      {/* One row on a wide screen, so the fields don't stretch across the whole list. */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          className="bg-background h-11 rounded-full sm:px-5"
          disabled={locating}
          onClick={locate}
        >
          <LocateFixedIcon className={cn(locating && 'animate-pulse')} aria-hidden />
          {locating ? 'Finding you…' : 'Use my location'}
        </Button>
        <form
          method="post"
          className="flex gap-2 sm:w-80"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">ZIP code</span>
            <MapPinIcon
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2"
              aria-hidden
            />
            <input
              value={zip}
              onChange={(e) => setZip(e.target.value)}
              inputMode="numeric"
              autoComplete="postal-code"
              placeholder="ZIP code"
              className="bg-background focus-visible:ring-ring/50 h-11 w-full rounded-full border pr-4 pl-11 text-base outline-none focus-visible:ring-[3px]"
            />
          </label>
          <Button
            type="submit"
            className="h-11 rounded-full px-5"
            disabled={pending || zip.length !== 5}
          >
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </form>
      </div>
      {located ? (
        <p
          role={located.error ? 'alert' : 'status'}
          className={cn('text-sm', located.error ? 'text-destructive' : 'font-medium')}
        >
          {located.error ?? `You’re in ${located.place}. Save to keep it.`}
        </p>
      ) : null}
      <button
        type="button"
        onClick={notNow}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 self-start rounded-md py-1 text-sm font-medium outline-none focus-visible:ring-[3px]"
      >
        Not now
      </button>
    </section>
  );
}

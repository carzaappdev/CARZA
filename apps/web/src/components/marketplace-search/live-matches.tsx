'use client';

import { useEffect, useState } from 'react';
import { SearchXIcon } from 'lucide-react';
import type { Matches } from '@/app/api/marketplace/matches/route';
import { EmptyState } from '@/components/feedback/empty-state';
import { EstimateNote } from '@/components/listings/estimate-note';
import { ListingCard } from '@/components/listings/listing-card';
import { Button } from '@/components/ui/button';

/**
 * The cars a search would list, on the search screen while someone types. Asked of the server when
 * the search changes; a question still on its way when the next one starts is called off, so a slow
 * answer can never replace a newer one.
 */
export function LiveMatches({
  query,
  text,
  filtered,
  signedIn,
  onShowAll,
  onOpenCar,
}: {
  /** The search as a query string: the list's filters, with the typed words. */
  query: string;
  text: string;
  /** The list has filters besides the words. */
  filtered: boolean;
  signedIn: boolean;
  onShowAll: () => void;
  /** A car is about to open: the screen is remembered for the way back. */
  onOpenCar: () => void;
}) {
  const [answer, setAnswer] = useState<{ query: string; matches: Matches | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    fetch(`/api/marketplace/matches?${query}`, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`matches ${response.status}`);
        const matches = (await response.json()) as Matches;
        setAnswer({ query, matches });
      })
      .catch(() => {
        if (!request.signal.aborted) setAnswer({ query, matches: null });
      });
    return () => request.abort();
  }, [query, attempt]);

  const box = 'mx-auto w-[min(calc(100%-34px),1040px)] pb-8';
  if (answer?.query !== query) {
    return (
      <p className="czs-pending" role="status">
        Searching…
      </p>
    );
  }
  if (!answer.matches) {
    return (
      <div role="alert" className={`${box} flex flex-col items-center gap-3 py-6 text-center`}>
        <p>Couldn’t load cars. Check your connection and try again.</p>
        <Button
          variant="outline"
          className="rounded-full"
          onClick={() => {
            setAnswer(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  const { rows, total, nothingNear, saved } = answer.matches;
  if (rows.length === 0) {
    return (
      <div className={box}>
        <EmptyState
          Icon={SearchXIcon}
          title={`No cars match “${text}”`}
          body={
            filtered
              ? 'Try fewer filters, or search by year, make, model or trim.'
              : 'Search by year, make, model or trim, like “2019 F-150” or “Range Rover”.'
          }
        />
      </div>
    );
  }
  return (
    <section
      aria-label="Matching cars"
      className={box}
      onClickCapture={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) onOpenCar();
      }}
    >
      <p className="text-muted-foreground mb-3 text-sm" role="status">
        {total.toLocaleString('en-US')} {total === 1 ? 'car' : 'cars'}
        {nothingNear ? ' · none nearby, so these are from everywhere' : ''}
      </p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((listing) => (
          <li key={listing.listing_id} className="flex">
            <ListingCard
              listing={listing}
              saved={saved.includes(listing.listing_id)}
              signedIn={signedIn}
            />
          </li>
        ))}
      </ul>
      {total > rows.length && (
        <Button className="mt-5 w-full rounded-full" onClick={onShowAll}>
          Show all {total.toLocaleString('en-US')} cars
        </Button>
      )}
      <div className="mt-5">
        <EstimateNote />
      </div>
    </section>
  );
}

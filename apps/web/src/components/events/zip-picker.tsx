'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ChevronDownIcon, Loader2Icon, LocateFixedIcon, MapPinIcon } from 'lucide-react';
import { toast } from 'sonner';
import { ZIP_COOKIE, ZIP_COOKIE_MAX_AGE } from '@/lib/search';
import { cn } from '@/lib/utils';

/**
 * "Near Austin, TX" chip that turns into a ZIP field or uses the device's location. Remembers a typed ZIP
 * in the same cookie as search; a device location only lives in the link, rounded to ~1 km. `path` is
 * the screen that lists things by place (Events unless said otherwise), with anything its address has to
 * keep.
 *
 * `plain` is its look beside a title (Services): the name of the place with an arrow, which stays there
 * and opens the ZIP field on a row of its own.
 */
export function ZipPicker({
  label,
  zip,
  path = '/events',
  plain = false,
}: {
  label: string;
  zip: string | null;
  path?: string;
  plain?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(zip ?? '');
  const [locating, setLocating] = useState(false);

  function show(place: string) {
    setEditing(false);
    router.push(`${path}${path.includes('?') ? '&' : '?'}${place}` as Route);
  }

  function locate() {
    if (!('geolocation' in navigator)) {
      toast.error('Your browser can’t share a location. Enter a ZIP code instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        show(`lat=${coords.latitude.toFixed(2)}&lng=${coords.longitude.toFixed(2)}`);
      },
      () => {
        setLocating(false);
        toast.error('We couldn’t get your location. Enter a ZIP code instead.');
      },
      { maximumAge: 10 * 60 * 1000, timeout: 10_000 },
    );
  }

  const button = plain ? (
    <button
      type="button"
      onClick={() => setEditing(!editing)}
      aria-expanded={editing}
      aria-label={`Change location, ${label}`}
      title={label}
      className="focus-visible:ring-ring/50 flex h-11 max-w-[48%] items-center gap-1.5 rounded-[9px] text-[.91rem] font-[615] tracking-[-.012em] text-muted-foreground dark:text-foreground outline-none focus-visible:ring-[3px] @max-[17.5rem]:max-w-full @max-[338px]:gap-1 @max-[338px]:text-[.85rem]"
    >
      <MapPinIcon className="size-[18px] shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
      <ChevronDownIcon
        className={cn('size-[18px] shrink-0', editing && 'rotate-180')}
        strokeWidth={2.6}
        aria-hidden
      />
    </button>
  ) : (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="bg-muted hover:bg-accent focus-visible:ring-ring/50 inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
    >
      <MapPinIcon className="size-4" aria-hidden />
      {label}
    </button>
  );
  const form = (
    <form
      method="get"
      className={cn('flex flex-wrap items-center gap-2', plain && 'w-full pb-1.5')}
      onSubmit={(e) => {
        e.preventDefault();
        if (!/^\d{5}$/.test(value)) return;
        // Nothing changed: a member's home, already filled in, stays out of the link.
        if (value === zip) return setEditing(false);
        const secure = window.location.protocol === 'https:' ? '; secure' : '';
        document.cookie = `${ZIP_COOKIE}=${value}; path=/; max-age=${ZIP_COOKIE_MAX_AGE}; samesite=lax${secure}`;
        show(`zip=${value}`);
      }}
    >
      <label htmlFor="events-zip" className="sr-only">
        ZIP code
      </label>
      <input
        id="events-zip"
        autoFocus
        inputMode="numeric"
        maxLength={5}
        placeholder="ZIP code"
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
        className="bg-background focus-visible:ring-ring/50 h-9 w-28 rounded-full border px-3 text-sm outline-none focus-visible:ring-[3px]"
      />
      <button
        type="submit"
        className="bg-primary text-primary-foreground h-9 rounded-full px-3 text-sm font-medium disabled:opacity-50"
        disabled={!/^\d{5}$/.test(value)}
      >
        Go
      </button>
      <button
        type="button"
        onClick={locate}
        disabled={locating}
        className="hover:bg-accent focus-visible:ring-ring/50 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium outline-none focus-visible:ring-[3px] disabled:opacity-50"
      >
        {locating ? (
          <Loader2Icon className="size-4 animate-spin" aria-hidden />
        ) : (
          <LocateFixedIcon className="size-4" aria-hidden />
        )}
        Use my location
      </button>
    </form>
  );
  return (
    <>
      {plain || !editing ? button : null}
      {editing ? form : null}
    </>
  );
}

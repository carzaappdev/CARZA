'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition } from 'react';
import { Loader2Icon, SearchIcon, XIcon } from 'lucide-react';

const SERVICES = '/parts/services';

/** Typed over the services and not searched for yet: still in the box on the way back from one. */
let draft = '';

/**
 * The search box on Services. What is typed goes to the page itself (`?q=…`), which then shows the shops
 * it finds in place of the six services; the × (and Escape) empties the box and brings them back.
 * `typed` is what the page is showing now and `place` the place picked on it, as a link holds it
 * ("zip=78701"): the place is kept either way.
 */
export function ServiceSearch({ typed, place }: { typed: string; place: string }) {
  const router = useRouter();
  const [searching, startTransition] = useTransition();
  const box = useRef<HTMLInputElement>(null);
  const sent = useRef(typed);

  // The box says what the page shows, also after Back. Not after a search sent from here, whoever typed
  // it may be typing on, and not on arrival: something may be typed before this code is there.
  useEffect(() => {
    if (box.current && typed !== sent.current) box.current.value = typed || draft;
    sent.current = typed;
  }, [typed]);

  function show(words: string) {
    draft = '';
    sent.current = words;
    const link = new URLSearchParams(place);
    if (words) link.set('q', words);
    const query = link.toString();
    startTransition(() => router.push((query ? `${SERVICES}?${query}` : SERVICES) as Route));
  }

  function clear() {
    if (!box.current) return;
    draft = '';
    box.current.value = '';
    box.current.focus();
    if (typed || searching) show('');
  }

  return (
    <form
      method="get"
      action={SERVICES}
      role="search"
      aria-label="Services and shops"
      onSubmit={(e) => {
        e.preventDefault();
        const words = box.current?.value.trim();
        if (!words) {
          clear();
          return;
        }
        // Puts a phone's keyboard away: it would cover what is found.
        box.current?.blur();
        if (words !== typed || searching) show(words);
      }}
      className="focus-within:ring-ring/50 mb-3 flex h-11 items-center rounded-[15px] text-muted-foreground bg-[#ebebeb] focus-within:ring-[3px] dark:bg-[#202020] dark:text-[#bdbdbd]"
    >
      <button
        type="submit"
        aria-label="Search"
        className="focus-visible:ring-ring/50 grid size-11 shrink-0 place-items-center rounded-[15px] outline-none focus-visible:ring-[3px]"
      >
        {searching ? (
          <Loader2Icon className="size-5 animate-spin" aria-hidden />
        ) : (
          <SearchIcon className="size-5" aria-hidden />
        )}
      </button>
      <input
        ref={box}
        name="q"
        type="search"
        defaultValue={typed || draft}
        maxLength={100}
        autoComplete="off"
        enterKeyHint="search"
        placeholder="Search services or shops"
        aria-label="Search services or shops"
        onChange={(e) => {
          draft = typed ? '' : e.target.value;
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          clear();
        }}
        className="peer h-full min-w-0 flex-1 font-[480] tracking-[-.012em] text-foreground outline-none placeholder:text-[.9375em] placeholder:text-muted-foreground dark:placeholder:text-[#bdbdbd] [&::-webkit-search-cancel-button]:hidden"
      />
      <button
        type="button"
        onClick={clear}
        aria-label="Clear search"
        className="focus-visible:ring-ring/50 grid size-11 shrink-0 place-items-center rounded-[15px] outline-none peer-placeholder-shown:hidden focus-visible:ring-[3px]"
      >
        <XIcon className="size-5" aria-hidden />
      </button>
      {/* For Enter before the page's own code has arrived: the browser sends the form itself then. */}
      {[...new URLSearchParams(place)].map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </form>
  );
}

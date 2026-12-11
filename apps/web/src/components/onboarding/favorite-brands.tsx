'use client';

import { useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';
import Image from 'next/image';
import { ArrowRightIcon, CheckIcon, SearchIcon, XIcon } from 'lucide-react';
import {
  FAVORITE_BRANDS,
  FAVORITE_BRANDS_MAX,
  type FavoriteBrand,
  type FavoriteBrandId,
} from '@carza/shared';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 9;
const PAGES = Math.ceil(FAVORITE_BRANDS.length / PAGE_SIZE);

/** First-run setup: pick up to five favourite brands. Optional; `onDone(null)` means skipped. */
export function FavoriteBrands({
  initial,
  pending,
  onDone,
}: {
  initial: FavoriteBrandId[];
  pending: boolean;
  onDone: (picked: FavoriteBrandId[] | null) => void;
}) {
  const [picked, setPicked] = useState(initial);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const touchX = useRef<number | null>(null);

  const q = query.trim().toLowerCase();
  const shown: readonly FavoriteBrand[] = q
    ? FAVORITE_BRANDS.filter((b) => `${b.name} ${b.id}`.toLowerCase().includes(q))
    : FAVORITE_BRANDS.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const full = picked.length >= FAVORITE_BRANDS_MAX;

  const toggle = (id: FavoriteBrandId) =>
    setPicked((now) =>
      now.includes(id)
        ? now.filter((p) => p !== id)
        : now.length < FAVORITE_BRANDS_MAX
          ? [...now, id]
          : now,
    );
  const turn = (by: number) => setPage((p) => Math.max(0, Math.min(PAGES - 1, p + by)));

  // Sideways swipes turn the page; up-and-down scrolling is left alone (touch-pan-y).
  function onTouchEnd(e: TouchEvent) {
    const start = touchX.current;
    touchX.current = null;
    const end = e.changedTouches[0]?.clientX;
    if (start === null || end === undefined || q) return;
    if (Math.abs(end - start) > 50) turn(end < start ? 1 : -1);
  }
  function onKeyDown(e: KeyboardEvent) {
    if (q) return;
    if (e.key === 'ArrowRight') turn(1);
    if (e.key === 'ArrowLeft') turn(-1);
  }

  return (
    <div className="flex flex-col">
      <header className="mb-7 flex flex-col gap-2.5">
        <h1 className="font-display text-3xl leading-tight font-bold tracking-tight">
          Choose your favorites.
        </h1>
        <p className="text-muted-foreground text-sm leading-relaxed">
          Select up to five car brands you’d like to see more of on Carza.
        </p>
      </header>

      <div className="mb-3.5 flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-[10px] font-bold tracking-[0.115em] uppercase">
          Select up to five
        </span>
        <span className="text-sm font-semibold tabular-nums" aria-live="polite">
          {picked.length} / {FAVORITE_BRANDS_MAX} selected
        </span>
      </div>

      {picked.length ? (
        <ul aria-label="Selected brands" className="mb-4 flex flex-wrap gap-2">
          {picked.map((id) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => toggle(id)}
                aria-label={`Remove ${id}`}
                className="bg-muted focus-visible:ring-ring/50 flex items-center gap-1.5 rounded-full py-1.5 pr-2 pl-3 text-xs font-semibold outline-none focus-visible:ring-[3px]"
              >
                {FAVORITE_BRANDS.find((b) => b.id === id)?.name}
                <XIcon className="text-muted-foreground size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="relative mb-4">
        <SearchIcon
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
          aria-hidden
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search car brands"
          placeholder="Search any car brand..."
          className="focus-visible:border-foreground/60 h-12 w-full rounded-xl border bg-transparent px-10 text-base outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="bg-muted absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-full"
          >
            <XIcon className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>

      {q ? (
        <p className="text-muted-foreground mb-3 text-xs">
          {shown.length} matching {shown.length === 1 ? 'brand' : 'brands'}
        </p>
      ) : null}

      <div
        role="group"
        aria-label="Brands"
        className="touch-pan-y"
        onTouchStart={(e) => (touchX.current = e.changedTouches[0]?.clientX ?? null)}
        onTouchEnd={onTouchEnd}
        onKeyDown={onKeyDown}
      >
        {shown.length ? (
          <ul className="grid grid-cols-3 gap-2.5">
            {shown.map((brand) => (
              <li key={brand.id}>
                <Tile
                  brand={brand}
                  picked={picked.includes(brand.id)}
                  disabled={full && !picked.includes(brand.id)}
                  onToggle={() => toggle(brand.id)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground py-12 text-center text-sm">No matching brands.</p>
        )}
      </div>

      {q ? null : (
        <>
          <nav aria-label="Brand pages" className="mt-6 flex items-center justify-center gap-1">
            {Array.from({ length: PAGES }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPage(i)}
                aria-label={`Brand page ${i + 1}`}
                aria-current={i === page ? 'page' : undefined}
                className="group grid h-6 place-items-center px-1"
              >
                <span
                  className={cn(
                    'h-[7px] rounded-full transition-[width] motion-reduce:transition-none',
                    i === page ? 'bg-foreground w-[22px]' : 'bg-muted-foreground/40 w-[7px]',
                  )}
                />
              </button>
            ))}
          </nav>
          <p className="text-muted-foreground mt-2 text-center text-xs">
            Swipe left or right for more brands · {page + 1} of {PAGES}
          </p>
        </>
      )}

      <div className="mt-6 flex flex-col gap-2">
        <button
          type="button"
          disabled={pending || !picked.length}
          onClick={() => onDone(picked)}
          className="bg-foreground text-background hover:bg-foreground/90 flex h-14 items-center justify-center gap-2 rounded-full font-semibold disabled:opacity-40"
        >
          {pending ? 'Saving…' : 'Continue'}
          {pending ? null : <ArrowRightIcon className="size-4" aria-hidden />}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => onDone(null)}
          className="focus-visible:ring-ring/50 h-12 rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
        >
          Skip for now
        </button>
      </div>
    </div>
  );
}

/** One brand: always a white tile, so every logo reads the same in day and night mode. */
function Tile({
  brand,
  picked,
  disabled,
  onToggle,
}: {
  brand: FavoriteBrand;
  picked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={picked}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'focus-visible:outline-foreground relative flex h-[113px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border bg-white px-1 py-2 text-neutral-900 outline-offset-2 transition-colors select-none focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none',
        picked ? 'border-neutral-600' : 'border-neutral-200 hover:border-neutral-400',
      )}
    >
      <span className="grid h-[66px] w-full place-items-center">
        {brand.logo && !broken ? (
          <Image
            src={`/brand/logos/${brand.logo}`}
            alt=""
            width={brand.width}
            height={brand.height}
            unoptimized
            draggable={false}
            onError={() => setBroken(true)}
            className="object-contain"
            style={{
              maxWidth: brand.width,
              maxHeight: brand.height,
              width: 'auto',
              height: 'auto',
            }}
          />
        ) : (
          <span className="text-[11px] font-extrabold tracking-wide uppercase">{brand.name}</span>
        )}
      </span>
      <span className="max-w-[96%] text-center text-[10px] leading-tight font-medium text-neutral-600">
        {brand.name}
      </span>
      {picked ? (
        <CheckIcon className="absolute top-2 right-2 size-4 text-neutral-800" aria-hidden />
      ) : null}
    </button>
  );
}

'use client';

import Image from 'next/image';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  SEARCH_BODY_STYLES,
  SEARCH_POPULAR_MAKES,
  type RecentSearch,
  type SearchIntent,
} from '@carza/shared';
import { Wordmark } from '@/components/brand/wordmark';
import './marketplace-search.css';

type Make = { slug: string; name: string };

// The makes with a monochrome logo of their own in the list of all makes.
const LOGOS = new Set<string>([
  ...SEARCH_POPULAR_MAKES.map((make) => make.slug),
  'lamborghini',
  'porsche',
  'tesla',
  'toyota',
]);
// Where each body style sits in the pictures: two columns, four rows.
const ROWS = ['0%', '33.333%', '66.667%', '100%'];
/** A name as it is matched: no case, accents, spaces or hyphens ("mercedes benz" finds Mercedes-Benz). */
const fold = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f\s-]/g, '');

const ICONS = {
  search: (
    <>
      <circle cx="10.7" cy="10.7" r="7.65" />
      <path d="m16.4 16.4 4.6 4.6" />
    </>
  ),
  history: <path d="M3 4v5h5M3.2 9A9 9 0 1 1 3.6 16M12 7.5V12l3 2" />,
  sliders: (
    <>
      <path d="M3 7h3m5 0h10M3 17h10m5 0h3" />
      <circle cx="8.5" cy="7" r="2.5" />
      <circle cx="15.5" cy="17" r="2.5" />
    </>
  ),
  pin: (
    <>
      <path d="M20 10c0 5.2-8 12-8 12S4 15.2 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.7" />
    </>
  ),
  down: <path d="m5.5 9 6.5 6.5L18.5 9" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  moon: <path d="M20.7 14.3A9.25 9.25 0 0 1 9.7 3.2 9.1 9.1 0 1 0 20.7 14.3Z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m-14.2 0 1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  heart: (
    <path d="M12 21C9.2 18.65 2 13.33 2 8.1 2 2.7 8.8 1.1 12 6c3.2-4.9 10-3.3 10 2.1 0 5.23-7.2 10.55-10 12.9Z" />
  ),
} satisfies Record<string, ReactNode>;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <i data-icon={name} aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {ICONS[name]}
      </svg>
    </i>
  );
}

/**
 * The Marketplace's vehicle search screen, as the owner's approved design draws it (2026-12-16): its
 * own top bar, the search box with Filters, then recent searches, popular makes and body styles.
 * Typing replaces those with the cars that match (`renderMatches`), a moment after the last letter.
 * It only shows and asks: what a choice does to the list is the parent's.
 */
export function SearchScreen({
  theme,
  initialText,
  focusInput,
  onLayer,
  makes,
  recent,
  filterCount,
  place,
  pending,
  onRecentChange,
  onSearch,
  onFilters,
  onSaved,
  onTheme,
  onClose,
  renderMatches,
}: {
  theme: 'light' | 'dark';
  initialText: string;
  /** Opened from the keyboard: the box takes the focus, to type in at once. */
  focusInput: boolean;
  /** The list of all makes opened or closed over the screen. */
  onLayer: (open: boolean) => void;
  /** The catalog's makes, for "View all". */
  makes: readonly Make[];
  recent: readonly RecentSearch[];
  filterCount: number;
  /** Where the list is kept near ("Salt Lake City, UT 84101"); none when it is nationwide. */
  place?: string;
  /** A search was chosen and its list is on the way. */
  pending: boolean;
  onRecentChange: (rows: RecentSearch[]) => void;
  onSearch: (intent: SearchIntent) => void;
  /** Open the filters, with the words typed so far. */
  onFilters: (text: string) => void;
  onSaved: (text: string) => void;
  onTheme: (next: 'light' | 'dark') => void;
  onClose: () => void;
  renderMatches: (text: string) => ReactNode;
}) {
  const [text, setText] = useState(initialText);
  const [preview, setPreview] = useState(initialText.trim());
  const [find, setFind] = useState('');
  const [undo, setUndo] = useState<{ rows: RecentSearch[]; message: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const allMakes = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const query = text.trim();
  const dark = theme === 'dark';
  const listed = makes.filter((make) => fold(make.name).includes(fold(find)));

  // Opened with a tap, to browse: the screen takes the focus, so a phone doesn't raise its keyboard.
  useEffect(() => {
    (focusInput ? field : root).current?.focus({ preventScroll: true });
  }, [focusInput]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 4000);
    return () => clearTimeout(timer);
  }, [undo]);
  // The matches follow the box a moment after the last letter: a pause in typing, not every key.
  useEffect(() => {
    const timer = setTimeout(() => setPreview(query), 250);
    return () => clearTimeout(timer);
  }, [query]);

  function choose(intent: SearchIntent) {
    allMakes.current?.close();
    field.current?.blur();
    onSearch(intent);
  }
  function remove(id?: string) {
    setUndo({
      rows: [...recent],
      message: id === undefined ? 'Recent searches cleared' : 'Search removed',
    });
    onRecentChange(id === undefined ? [] : recent.filter((row) => row.id !== id));
  }

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="region"
      aria-label="Search cars"
      aria-busy={pending}
      className="czs-screen"
      data-cz-theme={theme}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        if (allMakes.current?.open) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="czs" data-cz-theme={theme}>
        <header className="czs-header">
          <div className="czs-container czs-bar">
            <button
              type="button"
              className="czs-brand"
              aria-label="Back to Marketplace"
              onClick={onClose}
            >
              <Wordmark tone={dark ? 'dark' : 'light'} size="" sizes="128px" />
              <span className="czs-brand-label">Marketplace</span>
            </button>
            <div className="czs-actions">
              <button
                type="button"
                className="czs-location"
                aria-label={`Search area, ${place ?? 'nationwide'}`}
                onClick={() => onFilters(query)}
              >
                <Icon name="pin" />
                <span className="czs-wide">{place ?? 'Nationwide'}</span>
                <span className="czs-phone">{place?.split(',')[0] ?? 'Nationwide'}</span>
                <Icon name="down" />
              </button>
              <span className="czs-line" />
              <button
                type="button"
                className="czs-circle"
                aria-label="Saved cars"
                onClick={() => onSaved(query)}
              >
                <Icon name="heart" />
              </button>
              <button
                type="button"
                className="czs-circle czs-theme"
                aria-label={dark ? 'Light mode' : 'Dark mode'}
                onClick={() => onTheme(dark ? 'light' : 'dark')}
              >
                <Icon name={dark ? 'sun' : 'moon'} />
              </button>
            </div>
          </div>
        </header>

        <div className="czs-container czs-main">
          <form
            method="get"
            className="czs-search"
            role="search"
            aria-label="Find cars"
            onSubmit={(event) => {
              event.preventDefault();
              choose({ kind: 'text', text: query });
            }}
          >
            <div className="czs-field">
              <button type="submit" className="czs-lens" aria-label="Search">
                <Icon name="search" />
              </button>
              <input
                ref={field}
                className="czs-q"
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                spellCheck={false}
                maxLength={100}
                aria-label="Describe the car you’d like"
                placeholder="Describe the car you’d like"
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              {text && (
                <button
                  type="button"
                  aria-label="Clear search"
                  className="czs-clear czs-circle"
                  onClick={() => {
                    setText('');
                    field.current?.focus();
                  }}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
            <button
              type="button"
              className="czs-solid czs-filters"
              aria-haspopup="dialog"
              aria-label={filterCount ? `Filters, ${filterCount} applied` : 'Filters'}
              onClick={() => onFilters(query)}
            >
              <Icon name="sliders" />
              <span>Filters</span>
              {filterCount > 0 && <span className="czs-counter">{filterCount}</span>}
            </button>
          </form>

          {pending && (
            <p className="czs-pending" role="status">
              Loading cars…
            </p>
          )}

          {query ? null : (
            <>
              {recent.length > 0 && (
                <section className="czs-section czs-history-list" aria-label="Recent searches">
                  <div className="czs-section-head">
                    <h2>Recent searches</h2>
                    <button type="button" className="czs-link" onClick={() => remove()}>
                      Clear all
                    </button>
                  </div>
                  {recent.map((row) => (
                    <div className="czs-history" key={row.id}>
                      <button
                        type="button"
                        className="czs-restore"
                        title={row.label}
                        onClick={() => choose({ kind: 'recent', params: row.params })}
                      >
                        <Icon name="history" />
                        <span className="czs-query">{row.label}</span>
                        {row.extraFilters > 0 && (
                          <span className="czs-added">
                            + {row.extraFilters} {row.extraFilters === 1 ? 'filter' : 'filters'}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="czs-circle czs-remove"
                        aria-label={`Remove ${row.label} from recent searches`}
                        onClick={() => remove(row.id)}
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                  ))}
                </section>
              )}
              <section className="czs-section" aria-label="Popular makes">
                <div className="czs-section-head">
                  <h2>Popular makes</h2>
                  <button
                    type="button"
                    className="czs-link"
                    aria-label="View all makes"
                    aria-haspopup="dialog"
                    onClick={() => {
                      allMakes.current?.showModal();
                      onLayer(true);
                    }}
                  >
                    View all
                  </button>
                </div>
                <div className="czs-grid czs-makes">
                  {SEARCH_POPULAR_MAKES.map((make) => (
                    <button
                      key={make.slug}
                      type="button"
                      className="czs-tile czs-make"
                      onClick={() => choose({ kind: 'make', slug: make.slug })}
                    >
                      <Image
                        src={`/carza-search/badges/${make.slug}.svg`}
                        alt=""
                        width={54}
                        height={28}
                        unoptimized
                        className={`czs-${make.slug}`}
                      />
                      {make.name}
                    </button>
                  ))}
                </div>
              </section>
              <section className="czs-section" aria-label="Body styles">
                <div className="czs-section-head">
                  <h2>Body styles</h2>
                </div>
                <div className="czs-grid czs-styles">
                  {SEARCH_BODY_STYLES.map((style, index) => (
                    <button
                      key={style.label}
                      type="button"
                      className="czs-tile czs-style"
                      onClick={() => choose({ kind: 'body', values: style.values })}
                    >
                      <span
                        aria-hidden="true"
                        className="czs-art"
                        style={
                          {
                            '--czs-x': index % 2 ? '100%' : '0%',
                            '--czs-y': ROWS[Math.floor(index / 2)],
                          } as CSSProperties
                        }
                      />
                      {style.label}
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>

        <dialog
          ref={allMakes}
          aria-labelledby={heading}
          onClose={() => {
            setFind('');
            onLayer(false);
          }}
          onClick={(event) => {
            // A tap on the backdrop, outside the panel, closes it.
            if (event.target !== event.currentTarget) return;
            const box = event.currentTarget.getBoundingClientRect();
            const outside =
              event.clientX < box.left ||
              event.clientX > box.right ||
              event.clientY < box.top ||
              event.clientY > box.bottom;
            if (outside) event.currentTarget.close();
          }}
        >
          <div className="czs-dialog-header">
            <h2 id={heading}>All makes</h2>
            <button
              type="button"
              className="czs-circle"
              aria-label="Close"
              onClick={() => allMakes.current?.close()}
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="czs-contents">
            <div className="czs-all-search">
              <input
                type="search"
                className="czs-find-make"
                aria-label="Search makes"
                placeholder="Search makes"
                value={find}
                onChange={(event) => setFind(event.target.value)}
              />
            </div>
            <div className="czs-make-list">
              {listed.map((make) => (
                <button
                  type="button"
                  key={make.slug}
                  className="czs-make-row"
                  onClick={() => choose({ kind: 'make', slug: make.slug })}
                >
                  {LOGOS.has(make.slug) ? (
                    <Image
                      src={`/carza-search/logos/${make.slug}.svg`}
                      alt=""
                      width={36}
                      height={23}
                      unoptimized
                    />
                  ) : (
                    <span aria-hidden="true" className="czs-initial">
                      {make.name.charAt(0)}
                    </span>
                  )}
                  {make.name}
                </button>
              ))}
              {listed.length === 0 && (
                <p className="czs-no-make" role="status">
                  No matching makes
                </p>
              )}
            </div>
          </div>
        </dialog>

        {undo && (
          <div role="status" className="czs-undo">
            {undo.message}
            <button
              type="button"
              onClick={() => {
                onRecentChange(undo.rows);
                setUndo(null);
              }}
            >
              Undo
            </button>
          </div>
        )}
      </div>
      {query &&
        (preview === query ? (
          renderMatches(query)
        ) : (
          <p className="czs-pending" role="status">
            Searching…
          </p>
        ))}
    </div>
  );
}

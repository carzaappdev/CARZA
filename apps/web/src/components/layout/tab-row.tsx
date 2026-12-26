'use client';

import Link, { useLinkStatus } from 'next/link';
import {
  createContext,
  use,
  useEffect,
  useState,
  type ComponentProps,
  type Dispatch,
  type SetStateAction,
} from 'react';

const Tapped = createContext<{
  tapped: string | null;
  setTapped: Dispatch<SetStateAction<string | null>>;
}>({ tapped: null, setTapped: () => {} });

/**
 * A row of tabs or filters that reload the screen you are already on (`?tab=…`). Next keeps the old
 * screen up until the new one arrives, with no loading screen in between, so a tap would look ignored for
 * as long as the server takes. The row moves the highlight the moment a tab is tapped instead.
 * Style the chosen look with `data-selected:` (and `in-data-selected:` inside the link).
 */
export function TabRow(props: ComponentProps<'nav'>) {
  const [tapped, setTapped] = useState<string | null>(null);
  return (
    <Tapped value={{ tapped, setTapped }}>
      <nav {...props} />
    </Tapped>
  );
}

/** One tab in a TabRow. `selected` is the tab the screen is really showing; `aria-current` follows it. */
export function TabLink({
  selected,
  current = 'page',
  children,
  ...link
}: ComponentProps<typeof Link> & { selected: boolean; current?: 'page' | 'true' }) {
  const { tapped } = use(Tapped);
  const id = String(link.href);
  return (
    <Link
      {...link}
      aria-current={selected ? current : undefined}
      data-selected={(tapped === null ? selected : tapped === id) ? '' : undefined}
    >
      <ReportTap id={id} />
      {children}
    </Link>
  );
}

/** Tells the row while this link's screen is on its way. Next only reports that from inside the link. */
function ReportTap({ id }: { id: string }) {
  const { pending } = useLinkStatus();
  const { setTapped } = use(Tapped);
  useEffect(() => {
    if (!pending) return;
    setTapped(id);
    return () => setTapped((was) => (was === id ? null : was));
  }, [pending, id, setTapped]);
  return null;
}

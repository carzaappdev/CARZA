'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/**
 * The tabs under a part, one panel on show at a time: what it is, what it is listed for, who sells
 * it. It opens on the first. The arrow keys, Home and End move along the tabs, as tabs do.
 */
export function PartTabs({ tabs }: { tabs: { id: string; label: string; content: ReactNode }[] }) {
  const [open, setOpen] = useState(0);
  const base = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const shown = tabs[open];

  function onKeyDown(event: KeyboardEvent) {
    const last = tabs.length - 1;
    const moves: Record<string, number> = {
      ArrowRight: open === last ? 0 : open + 1,
      ArrowLeft: open === 0 ? last : open - 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setOpen(next);
    buttons.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label="About this part"
        className="flex border-b"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            ref={(button) => {
              buttons.current[i] = button;
            }}
            type="button"
            role="tab"
            id={`${base}tab-${tab.id}`}
            aria-selected={i === open}
            aria-controls={i === open ? `${base}panel-${tab.id}` : undefined}
            tabIndex={i === open ? 0 : -1}
            onClick={() => setOpen(i)}
            className="text-muted-foreground hover:text-foreground aria-selected:border-foreground aria-selected:text-foreground focus-visible:ring-ring/50 -mb-px h-12 flex-1 rounded-t-lg border-b-2 border-transparent px-2 text-[15px] font-semibold outline-none focus-visible:ring-[3px]"
          >
            {tab.label}
          </button>
        ))}
      </div>
      {shown ? (
        <div
          role="tabpanel"
          id={`${base}panel-${shown.id}`}
          aria-labelledby={`${base}tab-${shown.id}`}
          tabIndex={0}
          className="focus-visible:ring-ring/50 flex flex-col gap-3 rounded-lg outline-none focus-visible:ring-[3px]"
        >
          {shown.content}
        </div>
      ) : null}
    </div>
  );
}

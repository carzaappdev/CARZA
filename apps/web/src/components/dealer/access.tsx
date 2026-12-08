import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** "CARZA / DEALER ACCESS" above the dealer front door's headings. */
export function AccessKicker({ children = 'Carza / Dealer access' }: { children?: string }) {
  return (
    <p className="text-muted-foreground text-xs font-bold tracking-[0.17em] uppercase">
      {children}
    </p>
  );
}

/** Log In | Create Dealer Account. Two real pages, so each tab has its own address and Back works. */
export function AccessTabs({ active }: { active: 'login' | 'join' }) {
  const tabs: { key: 'login' | 'join'; href: Route; label: string }[] = [
    { key: 'login', href: '/dealer/login', label: 'Log In' },
    { key: 'join', href: '/dealer/join', label: 'Create Dealer Account' },
  ];
  return (
    <nav aria-label="Dealer access" className="bg-muted grid grid-cols-2 gap-1 rounded-2xl p-1.5">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === active ? 'page' : undefined}
          className={cn(
            'focus-visible:ring-ring/50 flex min-h-12 items-center justify-center rounded-xl px-2 text-center text-sm leading-tight font-bold outline-none focus-visible:ring-[3px]',
            tab.key === active
              ? 'bg-foreground text-background shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** A bordered block of the application form or the status page: "01 / Dealership information". */
export function AccessPanel({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border p-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="font-display text-lg leading-tight font-bold tracking-tight">{title}</h2>
        {hint ? <p className="text-muted-foreground text-sm">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A quiet note box. */
export function AccessNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn('bg-muted/60 rounded-xl border px-4 py-3 text-sm leading-relaxed', className)}
    >
      {children}
    </div>
  );
}

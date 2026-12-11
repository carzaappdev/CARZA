import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRightIcon, ChevronLeftIcon, LogOutIcon, type LucideIcon } from 'lucide-react';
import type { AuditEntry } from '@carza/db';
import {
  LISTING_STATUS_LABELS,
  OFFER_STATUS_LABELS,
  formatDay,
  formatPrice,
  type DealerRole,
  type ListingStatus,
  type OfferStatus,
} from '@carza/shared';
import { exitDealerTools } from '@/lib/actions/dealer-door';
import { cn } from '@/lib/utils';

// The approved Dealer Tools look, in Carza's own colors so it follows Light, Dark and System:
// an overline, a tight heavy headline, numbered tiles, bordered rows and small squared buttons.

export const ROLE_LABELS: Record<DealerRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  staff: 'Staff',
};

// A day is named where the dealership is, never where the server is: pass the dealership's time zone.
export { formatDay };

/** The squared dealer buttons: outline, dark (the main action), or text. */
export function dealerButton(variant: 'outline' | 'dark' | 'text' = 'outline', className?: string) {
  return cn(
    'focus-visible:ring-ring/50 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-bold whitespace-nowrap outline-none transition-colors focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-60',
    variant === 'dark' &&
      'bg-foreground text-background border-foreground hover:bg-foreground/90 border',
    variant === 'outline' && 'bg-background hover:bg-accent border',
    variant === 'text' && 'text-muted-foreground hover:text-foreground px-2',
    className,
  );
}

/** A filter tab above a list (inventory, leads): dark when it is the one showing. */
export const dealerTab = (active: boolean) =>
  cn(
    'focus-visible:ring-ring/50 rounded-[10px] border px-2.5 py-2 text-xs font-bold whitespace-nowrap outline-none focus-visible:ring-[3px]',
    active ? 'bg-foreground text-background border-foreground' : 'bg-muted text-muted-foreground',
  );

/** A textarea in a dealer form, to sit with the `Field`s around it. */
export const textareaClass =
  'border-input placeholder:text-muted-foreground/70 hover:border-foreground/40 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-2xl border bg-transparent px-4 py-3 text-base transition outline-none focus-visible:ring-4';

/** The input and note box of the small form inside a card (answering an offer or a test drive). */
export const cardFieldClass =
  'border-input placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-xl border bg-transparent px-3 py-2.5 text-base outline-none focus-visible:ring-4';

/** The buyer's side of the same, with a little more room: the dialogs on a listing, their offers. */
export const buyerFieldClass =
  'border-input placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-xl border bg-transparent px-3.5 py-2.5 text-base outline-none focus-visible:ring-4';

/** " (optional)", after the label of a field that can be left blank. */
export const OPTIONAL = <span className="text-muted-foreground font-normal"> (optional)</span>;

/**
 * The top of every business screen: where you are, which business, and your role there (shown, never
 * chosen). `back` adds the way back; the door icon leaves the business login for the members' app
 * (still signed in). Marketplace, Community and News don't need it: they are in the login's own tabs.
 * `tools` is what this business's tools are called, on the screens every kind of business has.
 */
export function DealerHeader({
  title,
  dealership,
  role,
  back,
  tools = 'Dealer Tools',
  nameInTitle = false,
}: {
  title: string;
  dealership: { id: string; name: string };
  role: DealerRole;
  back?: { href: Route; label: string };
  tools?: string;
  /** The title already says which business (a shop's own dashboard): don't repeat its name under it. */
  nameInTitle?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {back ? (
        <Link
          href={back.href}
          className="focus-visible:ring-ring/50 -ml-1 flex items-center gap-1.5 self-start rounded-lg px-1 py-1 text-sm font-bold outline-none focus-visible:ring-[3px]"
        >
          <ChevronLeftIcon className="size-4" aria-hidden /> {back.label}
        </Link>
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-muted-foreground text-[11px] font-extrabold tracking-[0.17em] uppercase">
            Carza / {tools}
          </p>
          <h1 className="font-display mt-2 text-3xl leading-[1.08] font-extrabold tracking-tight break-words">
            {title}
          </h1>
          <p className="text-muted-foreground mt-1.5 text-sm break-words">
            {nameInTitle ? ROLE_LABELS[role] : `${dealership.name} · ${ROLE_LABELS[role]}`}
          </p>
        </div>
        <form action={exitDealerTools} className="shrink-0">
          <button
            type="submit"
            aria-label={`Exit ${tools}`}
            title={`Exit ${tools}`}
            className="hover:bg-accent focus-visible:ring-ring/50 grid size-10 place-items-center rounded-xl border outline-none focus-visible:ring-[3px]"
          >
            <LogOutIcon className="size-[18px]" aria-hidden />
          </button>
        </form>
      </div>
    </div>
  );
}

/** "Back to dashboard" / "Back to inventory", as the approved screens word it. */
export const backTo = {
  dashboard: (dealershipId: string) => ({
    href: `/dealer/${dealershipId}` as Route,
    label: 'Back to dashboard',
  }),
  inventory: (dealershipId: string) => ({
    href: `/dealer/${dealershipId}/inventory` as Route,
    label: 'Back to inventory',
  }),
};

export function KpiGrid({ children }: { children: ReactNode }) {
  return <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{children}</ul>;
}

/** A number tile. A link when there is somewhere to go for the detail. */
export function Kpi({
  label,
  value,
  sub,
  href,
}: {
  label: string;
  value: string | number;
  sub: string;
  href?: Route;
}) {
  const body = (
    <>
      <span className="text-muted-foreground block text-[10px] font-bold tracking-[0.105em] uppercase">
        {label}
      </span>
      <span className="font-display mt-1.5 block text-[27px] leading-tight font-bold tracking-tight tabular-nums">
        {value}
      </span>
      <span className="text-muted-foreground mt-1 block text-[11px]">{sub}</span>
    </>
  );
  const box = 'bg-card block min-h-[104px] rounded-2xl border p-3.5';
  return (
    <li>
      {href ? (
        <Link
          href={href}
          className={cn(
            box,
            'hover:border-foreground/25 focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]',
          )}
        >
          {body}
        </Link>
      ) : (
        <div className={box}>{body}</div>
      )}
    </li>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
      {action}
    </div>
  );
}

/** A row on the dashboard that opens one of the tools. */
export function ToolLink({
  href,
  Icon,
  title,
  description,
  badge,
}: {
  href: Route;
  Icon: LucideIcon;
  title: string;
  description: string;
  /** A count worth attention (unread leads, open offers). Hidden at zero. */
  badge?: number;
}) {
  return (
    <li>
      <Link
        href={href}
        className="bg-card hover:border-foreground/25 focus-visible:ring-ring/50 grid min-h-[73px] grid-cols-[42px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[14px] border px-3 py-3 outline-none focus-visible:ring-[3px]"
      >
        <span className="bg-muted grid size-10 place-items-center rounded-xl">
          <Icon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-bold">
            {title}
            {badge ? (
              <span className="bg-foreground text-background rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold tabular-nums">
                {badge}
              </span>
            ) : null}
          </span>
          <span className="text-muted-foreground mt-1 block text-xs leading-snug">
            {description}
          </span>
        </span>
        <ArrowRightIcon className="size-[18px]" aria-hidden />
      </Link>
    </li>
  );
}

/** What happened, newest first: the audit trail as people read it, dated in the dealership's time. */
export function ActivityFeed({
  entries,
  empty,
  timeZone,
}: {
  entries: AuditEntry[];
  empty: string;
  timeZone: string;
}) {
  if (!entries.length) return <Blank>{empty}</Blank>;
  return (
    <ol className="bg-card divide-y rounded-[14px] border px-3.5">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-start gap-2.5 py-3"
        >
          <span aria-hidden className="bg-foreground mt-1.5 size-[7px] rounded-full" />
          <span className="min-w-0">
            <b className="block text-[13px] leading-snug font-bold break-words">{entry.summary}</b>
            {entry.detail ? (
              <span className="text-muted-foreground mt-0.5 block text-xs break-words">
                {entry.detail}
              </span>
            ) : null}
            <span className="text-muted-foreground/80 mt-0.5 block text-[11px]">
              {entry.actorKind === 'carza'
                ? 'CARZA'
                : entry.actorKind === 'buyer'
                  ? // Someone outside the team: a car's buyer, or a member writing to the shop.
                    entry.entityType === 'inquiry'
                    ? 'Member'
                    : 'Buyer'
                  : (entry.actorName ??
                    (entry.actorKind === 'system' ? 'Automatic' : 'Former staff'))}
            </span>
          </span>
          <time
            dateTime={entry.createdAt}
            className="text-muted-foreground text-[11px] whitespace-nowrap"
          >
            {formatDay(entry.createdAt, timeZone)}
          </time>
        </li>
      ))}
    </ol>
  );
}

/** The pill on a car: dark for on sale, amber for paused, grey for history. */
export function StatusBadge({ status, className }: { status: ListingStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-1 text-[10px] leading-none font-bold whitespace-nowrap',
        status === 'active' && 'bg-foreground text-background border-foreground',
        status === 'pending' && 'bg-background text-foreground',
        status === 'paused' &&
          'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200',
        (status === 'sold' || status === 'removed') && 'bg-muted text-muted-foreground',
        status === 'draft' && 'bg-background text-muted-foreground border-dashed',
        className,
      )}
    >
      {LISTING_STATUS_LABELS[status]}
    </span>
  );
}

/** The pill on an offer: dark while it waits for the dealer, amber for a counter, grey once over. */
export function OfferBadge({
  status,
  counterCents,
}: {
  status: OfferStatus;
  counterCents: number | null;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border px-2 py-1 text-[10px] leading-none font-bold whitespace-nowrap',
        status === 'open' && 'bg-foreground text-background border-foreground',
        status === 'countered' &&
          'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200',
        (status === 'accepted' || status === 'completed') &&
          'border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200',
        (status === 'declined' || status === 'withdrawn' || status === 'closed') &&
          'bg-muted text-muted-foreground',
      )}
    >
      {status === 'countered' && counterCents !== null
        ? `Countered ${formatPrice(counterCents)}`
        : OFFER_STATUS_LABELS[status]}
    </span>
  );
}

/** The dashed box for "nothing here". */
export function Blank({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted-foreground bg-muted/40 rounded-2xl border border-dashed px-4 py-10 text-center text-sm">
      {children}
    </p>
  );
}

/** A quiet bordered panel: a figure with its caption, or the car a form is about. */
export function MetricPanel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn('bg-muted/40 rounded-[14px] border p-3.5 text-sm leading-relaxed', className)}
    >
      {children}
    </div>
  );
}

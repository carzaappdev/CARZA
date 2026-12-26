import type { ReactNode } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import type { AuditEntry, Database } from '@carza/db';
import type { VerificationStatus } from '@carza/shared';
import { cn } from '@/lib/utils';

// The parts Carza's two review screens share: dealerships (/account/dealer-applications) and shops
// (/account/shop-applications).

type Queue = { key: string; label: string; statuses: VerificationStatus[] };
const TO_REVIEW: Queue = { key: 'review', label: 'To review', statuses: ['pending'] };

/** The review queues, and the one `q` asks for (To review if none). `party`: who "Waiting on" means. */
export function reviewQueues(q: unknown, party: string) {
  const queues: Queue[] = [
    TO_REVIEW,
    { key: 'waiting', label: `Waiting on ${party}`, statuses: ['needs_info'] },
    { key: 'approved', label: 'Approved', statuses: ['verified'] },
    { key: 'closed', label: 'Declined & suspended', statuses: ['rejected', 'suspended'] },
  ];
  return { queues, queue: queues.find((x) => x.key === q) ?? TO_REVIEW };
}

export function QueueNav({ queues, queue, path }: { queues: Queue[]; queue: Queue; path: string }) {
  return (
    <nav aria-label="Queues" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {queues.map((x) => (
        <Link
          key={x.key}
          href={`${path}?q=${x.key}` as Route}
          aria-current={x === queue ? 'page' : undefined}
          className={cn(
            'focus-visible:ring-ring/50 rounded-[10px] border px-3 py-2 text-xs font-bold whitespace-nowrap outline-none focus-visible:ring-[3px]',
            x === queue
              ? 'bg-foreground text-background border-foreground'
              : 'bg-muted text-muted-foreground',
          )}
        >
          {x.label}
        </Link>
      ))}
    </nav>
  );
}

/** Label and value rows; a row with nothing to say is left out. `children`: more rows at the end. */
export function ReviewFacts({
  facts,
  children,
}: {
  facts: [string, string | null | undefined][];
  children?: ReactNode;
}) {
  return (
    <dl className="divide-y text-sm">
      {facts.map(([label, value]) =>
        value ? (
          <div key={label} className="flex justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground shrink-0">{label}</dt>
            <dd className="min-w-0 text-right font-medium break-words whitespace-pre-line">
              {value}
            </dd>
          </div>
        ) : null,
      )}
      {children}
    </dl>
  );
}

/** The business's website as a fact row, and whether Carza has reviewed it. */
export function ReviewWebsite({
  website,
  reviewedAt,
}: {
  website: string;
  reviewedAt: string | null;
}) {
  return (
    <div className="flex justify-between gap-4 py-2.5">
      <dt className="text-muted-foreground shrink-0">Website</dt>
      <dd className="min-w-0 text-right font-medium break-all">
        {/* Shown as text, not a link: the reviewer decides whether to visit it. */}
        {website}
        <span className="text-muted-foreground block text-xs font-normal">
          {reviewedAt ? 'Reviewed: shown to the public' : 'Not reviewed: hidden from the public'}
        </span>
      </dd>
    </div>
  );
}

type Owner = Database['public']['Functions']['admin_dealership_owner']['Returns'][number];

/** Who owns the business, to contact. `business`: "dealership" or "business". */
export function ReviewAccount({ owners, business }: { owners: Owner[] | null; business: string }) {
  return (
    <section aria-labelledby="contact" className="flex flex-col gap-2 rounded-2xl border p-4">
      <h2 id="contact" className="font-display text-lg font-bold">
        Account
      </h2>
      {owners?.length ? (
        <ul className="divide-y text-sm">
          {owners.map((o) => (
            <li key={o.user_id} className="flex flex-col gap-0.5 py-2.5">
              <span className="font-medium">
                {o.display_name} <span className="text-muted-foreground">@{o.username}</span>
              </span>
              <span className="break-all">{o.email}</span>
              <span className="text-muted-foreground text-xs">
                {o.email_confirmed ? 'Email confirmed' : 'Email not confirmed yet'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">This {business} has no owner account.</p>
      )}
    </section>
  );
}

const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/** The business's full history, Carza's own notes included. */
export function ReviewHistory({ history }: { history: AuditEntry[] }) {
  return (
    <section aria-labelledby="history" className="flex flex-col gap-2 rounded-2xl border p-4">
      <h2 id="history" className="font-display text-lg font-bold">
        History
      </h2>
      {history.length ? (
        <ol className="divide-y text-sm">
          {history.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-0.5 py-2.5">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <b>
                  {entry.summary}
                  {entry.internal ? (
                    <span className="bg-muted ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold">
                      CARZA only
                    </span>
                  ) : null}
                </b>
                <span className="text-muted-foreground text-xs">
                  {dateTime.format(new Date(entry.createdAt))}
                </span>
              </span>
              {entry.detail ? (
                <span className="text-muted-foreground whitespace-pre-line">{entry.detail}</span>
              ) : null}
              <span className="text-muted-foreground text-xs">
                {entry.actorName ?? (entry.actorKind === 'system' ? 'System' : 'Former account')}
                {entry.actorKind === 'carza' ? ' · CARZA' : ''}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground text-sm">No history yet.</p>
      )}
    </section>
  );
}

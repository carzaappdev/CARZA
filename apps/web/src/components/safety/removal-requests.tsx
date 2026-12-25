import type { Route } from 'next';
import Link from 'next/link';
import type { RemovalRequest } from '@carza/db';
import {
  REMOVAL_HOURS,
  removalReference,
  removalTimeLeft,
  takedownTarget,
  type TakedownTarget,
} from '@carza/shared';
import { pathOf } from '@/components/feed/post-kind';
import { clientEnv } from '@/env/client';
import { cn } from '@/lib/utils';
import { RemovalActions } from './removal-actions';

const link = 'text-foreground font-semibold underline underline-offset-4';

/** Made here, and never from the person's own words: only something on Carza becomes a link. */
const addressOf = (target: TakedownTarget) => {
  if (target.kind === 'file')
    return `${clientEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${target.bucket}/${target.path}`;
  return target.kind === 'profile' ? `/u/${target.username}` : pathOf(target.kind, target.id);
};

/** For Carza's admins: who asked for an intimate image to be taken down, and how long is left for it. */
export function RemovalRequests({ requests }: { requests: RemovalRequest[] }) {
  const open = requests.filter((r) => !r.closed_at);
  const closed = requests.filter((r) => r.closed_at);
  if (!requests.length) return null;
  return (
    <section className="mb-8 text-sm">
      <h2 className="font-display text-lg font-bold tracking-tight">Image removal</h2>
      <p className="text-muted-foreground mt-1 mb-3">
        {open.length
          ? `An intimate image someone wants taken down. Each has to be down within ${REMOVAL_HOURS} hours.`
          : 'No open requests.'}
      </p>
      <ul className="flex flex-col gap-3">
        {open.map((r) => {
          const target = takedownTarget(r.location);
          const address = target && addressOf(target);
          const left = removalTimeLeft(r.created_at);
          return (
            <li key={r.id} className="flex flex-col gap-3 rounded-2xl border p-4">
              <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                {removalReference(r.id)} ·{' '}
                <span className={cn(left === 'Overdue' && 'text-destructive')}>{left}</span>
              </p>
              <p className="text-[15px] break-words whitespace-pre-wrap">{r.location}</p>
              {r.details ? (
                <p className="text-muted-foreground break-words whitespace-pre-wrap">
                  “{r.details}”
                </p>
              ) : null}
              <p className="break-words">
                From {r.name}, {r.for_someone_else ? 'for the person shown' : 'the person shown'}.{' '}
                <a
                  href={`mailto:${r.email}?subject=Your request to CARZA (${removalReference(r.id)})`}
                  className={link}
                >
                  Write to them
                </a>
              </p>
              {r.minor ? (
                <p className="text-destructive font-semibold">
                  The person shown was under 18, they say. Report it to the{' '}
                  <a href="https://www.cybertipline.org" className="underline underline-offset-4">
                    CyberTipline
                  </a>{' '}
                  too.
                </p>
              ) : null}
              {address ? (
                <Link href={address as Route} className={cn(link, 'self-start')}>
                  Open what they linked to
                </Link>
              ) : null}
              <RemovalActions requestId={r.id} address={address ?? ''} />
            </li>
          );
        })}
      </ul>
      {closed.length ? (
        <details className="mt-3">
          <summary className="cursor-pointer font-semibold">Closed ({closed.length})</summary>
          <ul className="text-muted-foreground mt-2 flex flex-col gap-2">
            {closed.map((r) => (
              <li key={r.id} className="break-words">
                <span className="text-foreground font-semibold">{removalReference(r.id)}</span> ·{' '}
                {new Date(r.created_at).toLocaleDateString('en-US', { timeZone: 'UTC' })} ·{' '}
                {r.taken_down ? 'Taken down' : 'Not taken down'} · {r.name}, {r.email}
                {r.note ? ` · ${r.note}` : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

import type { Route } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';

/**
 * In place of a box only members get (a reply, a comment, the discussion of an event): in the full app,
 * Join Carza and Sign in, the same two ways in as every other prompt to a visitor (the owner,
 * 2026-12-17); in the launch app, Sign in as before.
 */
export function JoinOrSignIn({
  what,
  next,
  className,
}: {
  /** "join the conversation", "comment". */
  what: string;
  /** Where joining or signing in comes back to. */
  next: string;
  className?: string;
}) {
  const query = `?next=${encodeURIComponent(next)}`;
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <p className="text-muted-foreground flex-1 text-[15px]">
        {FULL_EXPERIENCE ? 'Join Carza' : 'Sign in'} to {what}.
      </p>
      {FULL_EXPERIENCE ? (
        <Link
          href={`/sign-in${query}` as Route}
          className="text-sm font-semibold underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      ) : null}
      <Button asChild size="sm" className="rounded-full">
        <Link href={`${FULL_EXPERIENCE ? '/sign-up' : '/sign-in'}${query}` as Route}>
          {FULL_EXPERIENCE ? 'Join Carza' : 'Sign in'}
        </Link>
      </Button>
    </div>
  );
}

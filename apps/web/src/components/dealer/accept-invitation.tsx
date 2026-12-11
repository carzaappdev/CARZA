'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { FormMessage } from '@/components/auth/fields';
import { acceptInvitation } from '@/lib/actions/dealer-team';

/** "Join {business}": accepts the invitation for the logged-in account, then opens its tools. */
export function AcceptInvitation({
  token,
  dealershipName,
}: {
  token: string;
  dealershipName: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <button
        type="button"
        disabled={pending}
        className="bg-foreground text-background hover:bg-foreground/90 focus-visible:ring-ring/50 flex h-13 items-center justify-center rounded-full px-6 font-semibold outline-none focus-visible:ring-[3px] disabled:opacity-60"
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await acceptInvitation(token);
            if (!result.ok)
              return setError(
                result.error.code === 'UNAUTHENTICATED'
                  ? result.error.message
                  : 'This invitation can’t be accepted with this account. Log in with the email address it was sent to, or ask for a new invitation.',
              );
            // Straight to the business they just joined (the welcome checks the membership again).
            router.replace(`/dealer/welcome?d=${result.data.dealershipId}` as Route);
            router.refresh();
          })
        }
      >
        {pending ? 'Joining…' : `Join ${dealershipName}`}
      </button>
    </>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { joinEventByLink, leaveEvent } from '@/lib/actions/events';

/** A guest leaves a private event: it's gone from their view until someone invites them again. */
export function LeaveEventButton({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 rounded-md px-1 text-sm font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
      onClick={() => {
        if (
          !window.confirm(
            'Leave this private event? You won’t see it again unless you’re invited back.',
          )
        )
          return;
        startTransition(async () => {
          const result = await leaveEvent({ eventId });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success('You left the event');
          router.push('/events');
        });
      }}
    >
      Leave
    </button>
  );
}

/** On a private event's locked page, opened from its private link by a signed-in member. */
export function JoinByLinkButton({ eventId, token }: { eventId: string; token: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="lg"
      className="h-12 w-full max-w-xs rounded-xl text-base"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await joinEventByLink({ eventId, token });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success('You’re on the guest list');
          // The same page, now showing the event.
          router.replace(`/events/${eventId}`);
          router.refresh();
        })
      }
    >
      {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
      Join event
    </Button>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import type { PrivateListingAction } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { setPrivateListingState } from '@/lib/actions/private-listings';

/** What each button says, what it says when done, and what it asks first if it can't be undone. */
const WORDS: Record<PrivateListingAction, { label: string; done: string; confirm?: string }> = {
  publish: { label: 'Put on sale', done: 'Your car is on sale.' },
  pause: { label: 'Pause', done: 'Paused. Buyers can’t see it until you put it back.' },
  resume: { label: 'Put back on sale', done: 'Your car is back on sale.' },
  sold: {
    label: 'Mark as sold',
    done: 'Marked as sold.',
    confirm: 'Mark this car as sold? A sold listing can’t be changed or put back on sale.',
  },
  remove: {
    label: 'Remove',
    done: 'Listing removed.',
    confirm: 'Remove this listing? Its photos are deleted, and it can’t be brought back.',
  },
};

/** The things a member can do to one of their own listings, as the listing's state allows. */
export function MyListingActions({
  listingId,
  actions,
}: {
  listingId: string;
  actions: PrivateListingAction[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <>
      {actions.map((action) => {
        const { label, done, confirm } = WORDS[action];
        const primary = action === 'publish' || action === 'resume';
        return (
          <Button
            key={action}
            type="button"
            variant={primary ? 'default' : action === 'remove' ? 'ghost' : 'outline'}
            disabled={pending}
            onClick={() => {
              if (confirm && !window.confirm(confirm)) return;
              startTransition(async () => {
                const result = await setPrivateListingState({ listingId, action });
                if (!result.ok) return void toast.error(result.error.message);
                toast.success(done);
                router.refresh();
              });
            }}
          >
            {label}
          </Button>
        );
      })}
    </>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { removeListing } from '@/lib/actions/moderation';

/** For Carza's admins, on a member's car: take the listing off Carza. The server checks who asks. */
export function AdminRemoveListing({ listingId }: { listingId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending}
      className="text-destructive self-start"
      onClick={() => {
        if (!window.confirm('Remove this listing from Carza? The seller can’t bring it back.'))
          return;
        startTransition(async () => {
          const result = await removeListing({ listingId });
          if (!result.ok) return void toast.error(result.error.message);
          toast.success('Listing removed.');
          router.refresh();
        });
      }}
    >
      Remove listing (Carza admin)
    </Button>
  );
}

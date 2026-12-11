'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { BadgeCheckIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { setCreator } from '@/lib/actions/moderation';

/** Admin-only switch that approves someone as a Carza Creator (Collections replace My Garage), or takes it back. */
export function CreatorToggle({ userId, creator }: { userId: string; creator: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(creator);
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      className="rounded-full"
      disabled={pending}
      onClick={() => {
        if (
          on &&
          !window.confirm('Remove Creator status? Their collections stop showing publicly.')
        )
          return;
        startTransition(async () => {
          const result = await setCreator({ userId, creator: !on });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          setOn(result.data.creator);
          toast.success(
            result.data.creator ? 'Approved as a Carza Creator' : 'No longer a Creator',
          );
          router.refresh();
        });
      }}
    >
      <BadgeCheckIcon />
      {on ? 'Creator' : 'Approve as Creator'}
    </Button>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { BadgeCheckIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { setVerified } from '@/lib/actions/moderation';

/**
 * Admin-only switch that gives a member the verified badge (the blue check on their picture), or
 * takes it back. Only Carza gives badges: there is nothing for a member to apply for.
 */
export function VerifiedToggle({ userId, verified }: { userId: string; verified: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(verified);
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      className="rounded-full"
      disabled={pending}
      onClick={() => {
        if (on && !window.confirm('Remove the verified badge from this member?')) return;
        startTransition(async () => {
          const result = await setVerified({ userId, verified: !on });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          setOn(result.data.verified);
          toast.success(result.data.verified ? 'Verified badge given' : 'Verified badge removed');
          router.refresh();
        });
      }}
    >
      <BadgeCheckIcon />
      {on ? 'Verified' : 'Give verified badge'}
    </Button>
  );
}

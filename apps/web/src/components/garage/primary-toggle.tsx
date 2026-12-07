'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { StarIcon } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/browser';

/**
 * Marks one garage car as Primary: the car Parts & Services opens on. Kept with the account. The server
 * only ever honours a Primary that is in the person's own garage (see primaryCar), so a stale or foreign
 * id simply falls back to their first car.
 */
export function PrimaryToggle({ carId, primary }: { carId: string; primary: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (primary) {
    return (
      <p className="flex items-center gap-1.5 px-1 text-sm font-semibold">
        <StarIcon className="size-4 fill-current" aria-hidden />
        Primary vehicle
      </p>
    );
  }
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const { error } = await createClient().auth.updateUser({
            data: { primary_car_id: carId },
          });
          if (error) {
            toast.error('That didn’t save. Try again.');
            return;
          }
          router.refresh();
        })
      }
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex items-center gap-1.5 self-start rounded-full px-1 text-sm font-medium outline-none focus-visible:ring-[3px]"
    >
      <StarIcon className="size-4" aria-hidden />
      {pending ? 'Saving…' : 'Make primary'}
    </button>
  );
}

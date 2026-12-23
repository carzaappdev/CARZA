import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import type { ActionResult } from '@carza/shared';

/** Runs a server action, says how it went in a toast, and draws the page again once it has worked. */
export function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<ActionResult<null>>, done: string) =>
    startTransition(async () => {
      const result = await action();
      if (!result.ok) return void toast.error(result.error.message);
      toast.success(done);
      router.refresh();
    });
  return { pending, run };
}

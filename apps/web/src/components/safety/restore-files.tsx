'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { restoreFiles } from '@/lib/actions/moderation';

export function RestoreFiles() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = () =>
    startTransition(async () => {
      const result = await restoreFiles();
      if (!result.ok) return void toast.error(result.error.message);
      const { back, left } = result.data;
      const done = back ? `Put back: ${back}.` : 'Nothing to put back.';
      if (left) toast.error(`${done} Couldn’t check or put back: ${left}.`);
      else toast.success(back ? done : 'No file is missing.');
      router.refresh();
    });
  return (
    <Button size="sm" variant="outline" className="rounded-full" disabled={pending} onClick={run}>
      {pending ? 'Checking every file…' : 'Put lost files back'}
    </Button>
  );
}

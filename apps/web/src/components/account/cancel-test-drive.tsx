'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cancelTestDrive } from '@/lib/actions/dealer-leads';

/** Cancels a test drive the member asked for. The dealer is told. */
export function CancelTestDriveButton({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      className="self-start"
      disabled={pending}
      onClick={() => {
        if (!window.confirm('Cancel this test drive?')) return;
        startTransition(async () => {
          const result = await cancelTestDrive({ requestId });
          if (!result.ok) return void toast.error(result.error.message);
          toast.success('Cancelled. The dealer has been told.');
          router.refresh();
        });
      }}
    >
      {pending ? 'Cancelling…' : 'Cancel test drive'}
    </Button>
  );
}

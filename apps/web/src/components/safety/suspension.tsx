'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { BanIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { Suspension } from '@carza/db';
import { LIMITS } from '@carza/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { setSuspended } from '@/lib/actions/moderation';

function useSuspension(userId: string) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const set = (reason: string | null) =>
    startTransition(async () => {
      const result = await setSuspended({ userId, reason });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(reason ? 'Member suspended' : 'Suspension lifted');
      router.refresh();
    });
  return { pending, set };
}

/** Admin-only: suspends a member, once the admin has written down why. */
export function SuspendButton({ userId, username }: { userId: string; username: string }) {
  const { pending, set } = useSuspension(userId);
  const [reason, setReason] = useState('');
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-full">
          <BanIcon /> Suspend
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Suspend @{username}?</DialogTitle>
        <DialogDescription>
          They’re signed out everywhere and can’t sign in. Only Carza’s admins still see their
          profile and what they made. You can lift it at any time.
        </DialogDescription>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Why? Only Carza’s admins see this.
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={LIMITS.suspensionReasonMaxLength}
            rows={3}
            className="border-input focus-visible:ring-ring/50 rounded-xl border bg-transparent px-3 py-2 text-[15px] font-normal outline-none focus-visible:ring-[3px]"
          />
        </label>
        <Button
          variant="destructive"
          className="rounded-full"
          disabled={!reason.trim() || pending}
          onClick={() => set(reason)}
        >
          {pending ? 'Suspending…' : 'Suspend'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/** What an admin sees at the top of a suspended member's profile, with the way to lift it. */
export function SuspendedNotice({
  userId,
  suspension: { reason, created_at, by },
}: {
  userId: string;
  suspension: Suspension;
}) {
  const { pending, set } = useSuspension(userId);
  return (
    <section
      aria-label="Suspended"
      className="mb-3 flex flex-col items-start gap-2 rounded-2xl border p-4 text-sm"
    >
      <p className="font-semibold">
        Suspended {new Date(created_at).toLocaleDateString('en-US', { timeZone: 'UTC' })}
        {by ? ` by @${by.username}` : ''}
      </p>
      <p className="break-words whitespace-pre-wrap">{reason}</p>
      <p className="text-muted-foreground">
        Only Carza’s admins see this profile and what’s on it.
      </p>
      <Button
        variant="outline"
        size="sm"
        className="rounded-full"
        disabled={pending}
        onClick={() => set(null)}
      >
        Lift suspension
      </Button>
    </section>
  );
}

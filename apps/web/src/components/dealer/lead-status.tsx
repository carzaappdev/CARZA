'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { LEAD_STATUSES, LEAD_STATUS_LABELS, type LeadStatus } from '@carza/shared';
import { setLeadStatus } from '@/lib/actions/dealer-leads';
import { dealerButton } from './ui';

/** Where this lead stands. New leads become In progress on the first reply; the rest is set here. */
export function LeadStatusPicker({
  conversationId,
  status,
}: {
  conversationId: string;
  status: LeadStatus;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div role="group" aria-label="Lead status" className="flex flex-wrap gap-1.5">
      {LEAD_STATUSES.filter((option) => option !== 'new' || status === 'new').map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === status}
          disabled={pending || option === status}
          className={dealerButton(option === status ? 'dark' : 'outline', 'disabled:opacity-100')}
          onClick={() =>
            startTransition(async () => {
              const result = await setLeadStatus({ conversationId, status: option });
              if (!result.ok) return void toast.error(result.error.message);
              router.refresh();
            })
          }
        >
          {LEAD_STATUS_LABELS[option]}
        </button>
      ))}
    </div>
  );
}

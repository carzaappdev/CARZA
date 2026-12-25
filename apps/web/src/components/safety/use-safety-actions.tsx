'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { BanIcon, FlagIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  REMOVAL_HOURS,
  SHARED_KINDS,
  reportReasonsFor,
  type ReportInput,
  type ReportableTarget,
} from '@carza/shared';
import { pathOf } from '@/components/feed/post-kind';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { reportContent, setBlocked } from '@/lib/actions/safety';
import { cn } from '@/lib/utils';

const NOUN: Record<ReportableTarget, string> = {
  post: 'post',
  reel: 'reel',
  event: 'event',
  user: 'account',
  message: 'message',
  listing: 'listing',
  dealership: 'dealership',
  service_shop: 'shop',
  parts_shop: 'shop',
  part_review: 'review',
};

/**
 * "Report" and "Block" for someone else's post, reel, event or profile. Render `items` inside a
 * DropdownMenuContent and `dialog` anywhere outside it (the menu unmounts when it closes).
 * Both are null for your own content and when signed out.
 *
 * `reportOnly` names the other side ("the dealership", "the buyer", "the seller") where blocking
 * doesn't apply: a conversation with a dealership is with its whole team, not one member, and a car
 * for sale is reported as a listing, whoever is selling it. Reporting still does.
 */
export function useSafetyActions({
  targetType,
  targetId,
  owner,
  viewerId,
  onBlocked,
  reportOnly,
}: {
  targetType: ReportableTarget;
  targetId: string;
  owner: { id: string; username: string };
  viewerId: string | null;
  onBlocked?: () => void;
  reportOnly?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();

  if (!viewerId || viewerId === owner.id) return { items: null, dialog: null };
  const kind = SHARED_KINDS.find((shared) => shared === targetType);

  function block() {
    if (
      !window.confirm(
        `Block @${owner.username}? You won’t see each other’s posts, reels, events or reviews, and any follows between you are removed.`,
      )
    )
      return;
    startTransition(async () => {
      const result = await setBlocked({ userId: owner.id, blocked: true });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(`Blocked @${owner.username}`);
      if (onBlocked) onBlocked();
      else router.refresh();
    });
  }

  return {
    items: (
      <>
        <DropdownMenuItem onSelect={() => setOpen(true)}>
          <FlagIcon /> Report {NOUN[targetType]}
        </DropdownMenuItem>
        {reportOnly ? null : (
          <DropdownMenuItem
            className="text-destructive focus:text-destructive [&_svg]:text-destructive"
            onSelect={block}
          >
            <BanIcon /> Block @{owner.username}
          </DropdownMenuItem>
        )}
      </>
    ),
    dialog: (
      <ReportDialog
        open={open}
        onOpenChange={setOpen}
        targetType={targetType}
        targetId={targetId}
        onBlock={
          reportOnly
            ? null
            : () => {
                setOpen(false);
                block();
              }
        }
        whom={reportOnly ?? `@${owner.username}`}
        where={kind ? pathOf(kind, targetId) : reportOnly ? pathname : `/u/${owner.username}`}
      />
    ),
  };
}

function ReportDialog({
  open,
  onOpenChange,
  targetType,
  targetId,
  whom,
  where,
  onBlock,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetType: ReportableTarget;
  targetId: string;
  /** Who the report is about, as the dialog names them: "@username", or "the dealership". */
  whom: string;
  /** Where it is on Carza, for a request to take an image down: its page, or the member's profile. */
  where: string;
  /** Null where blocking doesn't apply. */
  onBlock: (() => void) | null;
}) {
  const [reason, setReason] = useState<ReportInput['reason'] | null>(null);
  const [details, setDetails] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!reason) return;
    startTransition(async () => {
      const result = await reportContent({ targetType, targetId, reason, details });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setSent(true);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setReason(null);
          setDetails('');
          setSent(false);
        }
      }}
    >
      <DialogContent>
        {sent ? (
          <>
            <DialogTitle>Thanks for letting us know</DialogTitle>
            <DialogDescription>
              {onBlock
                ? `We’ll review it. If you don’t want to see ${whom} anymore, you can block them.`
                : 'We’ll review it.'}
            </DialogDescription>
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <Button className="rounded-full" onClick={() => onOpenChange(false)}>
                Done
              </Button>
              {onBlock ? (
                <Button variant="outline" className="rounded-full" onClick={onBlock}>
                  Block {whom}
                </Button>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <DialogTitle>Report this {NOUN[targetType]}</DialogTitle>
            <DialogDescription>
              Reports are private. {whom.charAt(0).toUpperCase() + whom.slice(1)} won’t know it was
              you.
            </DialogDescription>
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Reason</legend>
              {reportReasonsFor(targetType).map(([value, label]) => (
                <label
                  key={value}
                  className={cn(
                    'hover:bg-accent has-focus-visible:ring-ring/50 flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 text-[15px] has-focus-visible:ring-[3px]',
                    reason === value && 'border-primary bg-primary/10',
                  )}
                >
                  <input
                    type="radio"
                    name="reason"
                    value={value}
                    checked={reason === value}
                    onChange={() => setReason(value)}
                    className="accent-foreground size-4"
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            {reason === 'offensive' ? (
              <p className="text-muted-foreground text-sm">
                An intimate image shared without consent?{' '}
                <Link
                  href={{ pathname: '/image-removal', query: { where } }}
                  className="text-foreground font-semibold underline underline-offset-4"
                >
                  Ask us to take it down
                </Link>{' '}
                within {REMOVAL_HOURS} hours.
              </p>
            ) : null}
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Anything else? (optional)
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                maxLength={2000}
                rows={3}
                className="border-input focus-visible:ring-ring/50 rounded-xl border bg-transparent px-3 py-2 text-[15px] font-normal outline-none focus-visible:ring-[3px]"
              />
            </label>
            <Button className="rounded-full" disabled={!reason || pending} onClick={submit}>
              {pending ? 'Sending…' : 'Send report'}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

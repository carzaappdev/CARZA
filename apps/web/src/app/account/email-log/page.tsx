import type { Metadata } from 'next';
import { MailIcon } from 'lucide-react';
import { getEmailLog } from '@carza/db';
import { serverEnv } from '@/env/server';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Email log' };

const KINDS: Record<string, string> = {
  dealer_invitation: 'Team invitation',
  dealership_verified: 'Dealership approved',
  dealership_needs_info: 'More information needed',
  dealership_rejected: 'Application declined',
  dealership_suspended: 'Dealership suspended',
  shop_approved: 'Shop approved',
  shop_needs_info: 'More information needed (shop)',
  shop_declined: 'Shop application declined',
  shop_suspended: 'Shop suspended',
  new_message: 'Message',
  test_drive_requested: 'Test drive requested',
  test_drive_confirmed: 'Test drive confirmed',
  test_drive_declined: 'Test drive declined',
  test_drive_cancelled: 'Test drive cancelled',
  offer_received: 'Offer received',
  offer_accepted: 'Offer accepted',
  offer_countered: 'Counteroffer',
  offer_declined: 'Offer declined or closed',
  offer_withdrawn: 'Offer withdrawn',
};

const STATUSES: Record<string, { label: string; tone: 'good' | 'quiet' | 'bad' }> = {
  sent: { label: 'Sent', tone: 'good' },
  queued: { label: 'Sending', tone: 'quiet' },
  logged: { label: 'Recorded, not sent', tone: 'quiet' },
  skipped: { label: 'Skipped', tone: 'quiet' },
  failed: { label: 'Failed', tone: 'bad' },
  bounced: { label: 'Bounced', tone: 'bad' },
  complained: { label: 'Marked as spam', tone: 'bad' },
};

const when = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Carza's own view of the app's email: the latest messages it tried to send and what became of each.
 * No message bodies are kept, and never an invitation link. Admins only (the database refuses anyone
 * else). The banner says plainly whether a mail provider is connected: until one is, every email is
 * recorded here and not sent.
 */
export default async function EmailLogPage() {
  await requireAdmin('/account/email-log');
  const entries = await getEmailLog(await createClient());
  const connected = Boolean(serverEnv.RESEND_API_KEY && serverEnv.EMAIL_FROM);

  return (
    <>
      <PageHeader
        title="Email log"
        description="Emails the app sent or tried to send, newest first."
      />
      <p
        role="status"
        className={cn(
          'rounded-2xl border px-4 py-3 text-sm',
          connected
            ? 'bg-muted/50'
            : 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100',
        )}
      >
        {connected
          ? 'A mail provider is connected. Emails are being handed to it for delivery.'
          : 'No mail provider is connected. Emails are recorded here and are not being sent.'}
      </p>
      {entries.length ? (
        <ul className="divide-y rounded-2xl border">
          {entries.map((entry) => {
            const status = STATUSES[entry.status] ?? { label: entry.status, tone: 'quiet' };
            return (
              <li key={entry.id} className="flex flex-col gap-1 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <b className="min-w-0 break-words">{entry.subject}</b>
                  <span
                    className={cn(
                      'shrink-0 rounded-full border px-2 py-1 text-[11px] leading-none font-semibold whitespace-nowrap',
                      status.tone === 'good' &&
                        'border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200',
                      status.tone === 'bad' && 'border-destructive/40 text-destructive',
                      status.tone === 'quiet' && 'bg-muted text-muted-foreground',
                    )}
                  >
                    {status.label}
                  </span>
                </div>
                <span className="text-muted-foreground break-all">
                  {KINDS[entry.kind] ?? entry.kind} · to {entry.to}
                </span>
                <span className="text-muted-foreground text-xs">
                  {when.format(new Date(entry.createdAt))}
                  {entry.note ? ` · ${entry.note}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          Icon={MailIcon}
          title="No emails yet"
          body="Team invitations and Marketplace notification emails appear here."
        />
      )}
    </>
  );
}

import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { MailCheckIcon, ShieldCheckIcon } from 'lucide-react';
import { invitationTokenSchema } from '@carza/shared';
import { AcceptInvitation } from '@/components/dealer/accept-invitation';
import { AccessKicker, AccessNote, AccessPanel } from '@/components/dealer/access';
import { ROLE_LABELS, formatDay } from '@/components/dealer/ui';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

// The link is a secret: keep it out of search engines and out of the Referer header.
export const metadata: Metadata = {
  title: 'Team invitation',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const button =
  'bg-foreground text-background hover:bg-foreground/90 focus-visible:ring-ring/50 flex h-13 items-center justify-center rounded-full px-6 font-semibold outline-none focus-visible:ring-[3px]';

/**
 * Where an invitation link lands. It says which business is inviting (a dealership, or a shop) and as
 * what, and lets the invited person accept once they are logged in with the address the invitation
 * was sent to. A link that is wrong, used, expired or revoked shows the same message whatever the
 * reason.
 */
export default async function DealerInvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const token = invitationTokenSchema.safeParse((await params).token);
  const supabase = await createClient();
  const [user, preview] = await Promise.all([
    getUser(),
    token.success
      ? supabase.rpc('preview_dealership_invitation', { p_token: token.data })
      : Promise.resolve({ data: null }),
  ]);
  const invitation = preview.data?.[0];

  if (!token.success || !invitation)
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <AccessKicker />
          <h1 className="font-display text-3xl leading-[1.08] font-extrabold tracking-tight">
            This invitation isn’t available.
          </h1>
          <p className="text-muted-foreground text-[15px] leading-relaxed">
            It may have been used, revoked or replaced, or it is more than 7 days old. Ask the
            person who invited you to send a new one.
          </p>
        </div>
        <Link href="/dealer/login" className={button}>
          Dealer Log In
        </Link>
      </div>
    );

  const here = `/dealer/invite/${token.data}`;
  // A dealership's new hire reads the dealer wording; a shop's is not told about Dealer Tools.
  const business = invitation.dealer ? 'dealership' : 'business';
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>
          {invitation.dealer ? 'Carza / Dealer invitation' : 'Carza / Team invitation'}
        </AccessKicker>
        <h1 className="font-display text-3xl leading-[1.08] font-extrabold tracking-tight break-words">
          Join {invitation.dealership_name}.
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          You’ve been invited to work in this {business}’s CARZA{' '}
          {invitation.dealer ? 'Dealer Tools' : 'tools'} as{' '}
          <strong className="text-foreground">{ROLE_LABELS[invitation.role]}</strong>.
        </p>
      </div>

      <AccessPanel
        title={user ? 'Accept your invitation' : 'Log in to accept'}
        hint={
          <>
            Sent to <strong className="text-foreground">{invitation.email_hint}</strong>. It works
            once, until {formatDay(invitation.expires_at, invitation.timezone)}, and only for the
            account with that email address.
          </>
        }
      >
        {user ? (
          <>
            <p className="text-sm">
              You’re logged in as <strong className="break-all">{user.email}</strong>.
            </p>
            <AcceptInvitation token={token.data} dealershipName={invitation.dealership_name} />
          </>
        ) : (
          <>
            <Link href={{ pathname: '/dealer/login', query: { next: here } }} className={button}>
              Log In to Accept
            </Link>
            <p className="text-muted-foreground flex gap-2.5 text-sm">
              <MailCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                New to CARZA?{' '}
                <Link
                  href={'/sign-up' as Route}
                  className="text-foreground font-semibold hover:underline"
                >
                  Create your account
                </Link>{' '}
                with that email address, confirm it, then open this link again.
              </span>
            </p>
          </>
        )}
      </AccessPanel>

      <AccessNote className="flex gap-3">
        <ShieldCheckIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
        <span className="text-muted-foreground">
          Accepting gives you access to this one {business} only. Its owner and admins can change
          your role or remove your access at any time.
        </span>
      </AccessNote>
    </div>
  );
}

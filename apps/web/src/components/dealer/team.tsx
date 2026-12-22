'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ActionResult, DealerRole } from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import {
  inviteMember,
  removeMember,
  revokeInvitation,
  setMemberRole,
} from '@/lib/actions/dealer-team';
import { ROLE_LABELS, dealerButton } from './ui';

const field =
  'border-input placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-foreground/10 bg-background h-11 w-full rounded-xl border px-3 text-base outline-none focus-visible:ring-4';

/**
 * Invite someone by email, as staff or admin. The link is shown once, here, for the inviter to pass
 * on: it works for seven days, once, and only for an account with that email address.
 */
export function InviteForm({
  dealershipId,
  descriptions,
}: {
  dealershipId: string;
  /** What each role can do at this business (roleDescriptions). */
  descriptions: Record<DealerRole, string>;
}) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'staff' | 'admin'>('staff');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string; link: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setCopied(false);
    startTransition(async () => {
      const result = await inviteMember({ dealershipId, email, role });
      if (!result.ok) return setError(result.error.message);
      setSent({ email: email.trim().toLowerCase(), ...result.data });
      setEmail('');
      router.refresh();
    });
  }

  return (
    <form
      method="post"
      onSubmit={onSubmit}
      className="bg-card flex flex-col gap-3 rounded-[14px] border p-4"
    >
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-email" className="text-sm font-semibold">
            Work email
          </label>
          <input
            id="invite-email"
            type="email"
            autoComplete="off"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@yourbusiness.com"
            className={field}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-role" className="text-sm font-semibold">
            Role
          </label>
          <select
            id="invite-role"
            value={role}
            onChange={(e) => setRole(e.target.value === 'admin' ? 'admin' : 'staff')}
            className={field}
          >
            <option value="staff">{ROLE_LABELS.staff}</option>
            <option value="admin">{ROLE_LABELS.admin}</option>
          </select>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">{descriptions[role]}</p>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <button type="submit" disabled={pending} className={dealerButton('dark', 'self-start')}>
        {pending ? 'Creating…' : 'Create Invitation'}
      </button>
      {sent ? (
        <div
          role="status"
          className="bg-muted/50 flex flex-col gap-2 rounded-xl border p-3 text-sm"
        >
          <p>
            <b>Invitation ready for {sent.email}.</b>{' '}
            {sent.emailed
              ? 'We’ve emailed it to them. You can also send them this link yourself.'
              : 'Send them this link.'}{' '}
            It works once, for 7 days, and only when they are logged in with that email address. It
            isn’t shown again.
          </p>
          <code className="bg-background rounded-lg border px-2.5 py-2 text-xs break-all">
            {sent.link}
          </code>
          <button
            type="button"
            className={dealerButton('outline', 'self-start')}
            onClick={() =>
              void navigator.clipboard.writeText(sent.link).then(
                () => setCopied(true),
                () => toast.error('Couldn’t copy. Select the link and copy it.'),
              )
            }
          >
            {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
            {copied ? 'Copied' : 'Copy Link'}
          </button>
        </div>
      ) : null}
    </form>
  );
}

function useRun() {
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

/** A member's role as a dropdown of the roles this person may give, and the way to remove them. */
export function MemberControls({
  dealershipId,
  userId,
  name,
  role,
  roles,
}: {
  dealershipId: string;
  userId: string;
  name: string;
  role: DealerRole;
  /** The roles the signed-in person can assign. The server checks again. */
  roles: DealerRole[];
}) {
  const { pending, run } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <label className="sr-only" htmlFor={`role-${userId}`}>
        Role for {name}
      </label>
      <select
        id={`role-${userId}`}
        value={role}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as DealerRole;
          if (next === 'owner' && !window.confirm(`Make ${name} an owner of this business?`))
            return;
          run(
            () => setMemberRole({ dealershipId, userId, role: next }),
            `${name} is now ${ROLE_LABELS[next]}.`,
          );
        }}
        className="border-input bg-background focus-visible:border-foreground focus-visible:ring-foreground/10 h-10 rounded-[10px] border px-2 text-xs font-bold outline-none focus-visible:ring-4"
      >
        {roles.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={pending}
        className={dealerButton('text')}
        onClick={() => {
          if (!window.confirm(`Remove ${name} from the team? Their access ends straight away.`))
            return;
          run(() => removeMember({ dealershipId, userId }), `${name} was removed.`);
        }}
      >
        Remove
      </button>
    </div>
  );
}

export function RevokeInvitationButton({
  invitationId,
  expired,
}: {
  invitationId: string;
  expired: boolean;
}) {
  const { pending, run } = useRun();
  return (
    <button
      type="button"
      disabled={pending}
      className={dealerButton('outline')}
      onClick={() =>
        run(
          () => revokeInvitation({ invitationId }),
          expired ? 'Removed.' : 'Invitation revoked. Its link no longer works.',
        )
      }
    >
      {expired ? 'Clear' : 'Revoke'}
    </button>
  );
}

import type { Route } from 'next';
import Link from 'next/link';
import { LockIcon } from 'lucide-react';
import type { ProfileBadge } from '@carza/shared';
import { UserAvatar } from '@/components/feed/user-avatar';
import { JoinOrSignIn } from '@/components/layout/join-or-sign-in';
import { JoinByLinkButton } from './guest-actions';

/**
 * What someone who isn't invited sees at a private event's address: that it's private, and who hosts
 * it (the owner's choice, 2026-12-20), nothing else. With the private link, a way in.
 */
export function PrivateEventLocked({
  eventId,
  host,
  invite,
  signedIn,
}: {
  eventId: string;
  host: {
    username: string;
    display_name: string;
    avatar_path: string | null;
    badge: ProfileBadge | null;
  };
  /** The secret from the private link, already checked for shape. */
  invite: string | null;
  signedIn: boolean;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col items-center gap-4 px-6 py-16 text-center sm:border-x">
      <span className="bg-muted grid size-14 place-items-center rounded-full">
        <LockIcon className="size-6" aria-hidden />
      </span>
      <h1 className="font-display text-2xl font-bold tracking-tight">Private event</h1>
      <Link
        href={`/u/${host.username}` as Route}
        className="hover:bg-accent/60 focus-visible:ring-ring/50 flex items-center gap-2 rounded-xl p-2 outline-none focus-visible:ring-[3px]"
      >
        <UserAvatar
          name={host.display_name}
          path={host.avatar_path}
          badge={host.badge}
          className="size-9"
        />
        <span className="text-[15px]">
          Hosted by <span className="font-semibold">{host.display_name}</span>
        </span>
      </Link>
      <p className="text-muted-foreground max-w-sm text-[15px]">
        {invite
          ? 'You have the host’s private link. Join to see the event and RSVP.'
          : 'Only the people the host invites can see this event.'}
      </p>
      {invite && signedIn ? (
        <JoinByLinkButton eventId={eventId} token={invite} />
      ) : !signedIn ? (
        <JoinOrSignIn
          what={invite ? 'join this event' : 'see the events you’re invited to'}
          next={`/events/${eventId}${invite ? `?invite=${invite}` : ''}`}
          className="w-full max-w-sm rounded-xl border p-4 text-left"
        />
      ) : null}
    </div>
  );
}

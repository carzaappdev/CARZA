'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { MoreHorizontalIcon, SearchIcon, ShieldIcon, UserMinusIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { EventGuest } from '@carza/db';
import { EVENT_MAX_ADMINS, type ProfileBadge } from '@carza/shared';
import { UserAvatar } from '@/components/feed/user-avatar';
import { ShareButton } from '@/components/listings/share-button';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import {
  findInvitees,
  inviteToEvent,
  removeGuest,
  setGuestAdmin,
  setInviteLink,
  type Invitee,
} from '@/lib/actions/events';

type Person = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  badge: ProfileBadge | null;
};

/**
 * A private event's guest list, for its host and admins: find members to invite, share the private
 * link, and (the host) pick up to 3 admins. The database checks every step.
 */
export function GuestList({
  eventId,
  eventTitle,
  host,
  viewerIsHost,
  guests,
  linkToken,
  siteUrl,
  open,
}: {
  eventId: string;
  eventTitle: string;
  host: Person;
  viewerIsHost: boolean;
  guests: EventGuest[];
  linkToken: string | null;
  siteUrl: string;
  /** False once the event is cancelled or over: no more invites. */
  open: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; people: Invitee[] }>({
    query: '',
    people: [],
  });
  const onList = new Set([host.id, ...guests.map((g) => g.id)]);
  const admins = guests.filter((g) => g.isAdmin).length;
  const linkPath = linkToken ? `/events/${eventId}?invite=${linkToken}` : null;

  // Search as they type, a moment after they stop.
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let live = true;
    const timer = setTimeout(async () => {
      const result = await findInvitees(q);
      if (live) setFound({ query: q, people: result.ok ? result.data : [] });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);
  const people = query.trim() && found.query === query.trim() ? found.people : [];

  function run(action: () => Promise<{ ok: boolean; error?: { message: string } }>, done: string) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error?.message ?? 'Something went wrong. Try again.');
        return;
      }
      toast.success(done);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-8">
      {open ? (
        <section aria-labelledby="invite-heading" className="flex flex-col gap-3">
          <h2 id="invite-heading" className="font-display text-lg font-bold">
            Invite people
          </h2>
          <label className="bg-background focus-within:ring-ring/50 flex h-11 items-center gap-2 rounded-lg border px-3 focus-within:ring-[3px]">
            <SearchIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="sr-only">Search members</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name or @username"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
          </label>
          {people.length ? (
            <ul className="flex flex-col">
              {people.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2">
                  <UserAvatar
                    name={p.displayName}
                    path={p.avatarPath}
                    badge={p.badge}
                    className="size-10"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.displayName}</span>
                    <span className="text-muted-foreground block truncate text-sm">
                      @{p.username}
                    </span>
                  </span>
                  {onList.has(p.id) ? (
                    <span className="text-muted-foreground text-sm font-semibold">
                      {p.id === host.id ? 'Host' : 'Invited'}
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      className="rounded-full"
                      disabled={pending}
                      onClick={() =>
                        run(
                          () => inviteToEvent({ eventId, userId: p.id }),
                          `Invited ${p.displayName}`,
                        )
                      }
                    >
                      Invite
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : query.trim() && found.query === query.trim() ? (
            <p className="text-muted-foreground text-sm">No members match “{query.trim()}”.</p>
          ) : null}
        </section>
      ) : null}

      {open ? (
        <section
          aria-labelledby="link-heading"
          className="flex flex-col gap-3 rounded-xl border p-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 id="link-heading" className="text-[15px] font-semibold">
                Private link
              </h2>
              <p id="link-hint" className="text-muted-foreground text-sm">
                Anyone with the link can join once they’re signed in. Turn it off and the link stops
                working.
              </p>
            </div>
            <Switch
              aria-labelledby="link-heading"
              aria-describedby="link-hint"
              checked={linkToken !== null}
              disabled={pending}
              onCheckedChange={(on) =>
                run(
                  () => setInviteLink({ eventId, on }),
                  on ? 'Private link is on' : 'Private link is off',
                )
              }
            />
          </div>
          {linkPath ? (
            <div className="flex items-center gap-2">
              <p className="bg-muted text-muted-foreground min-w-0 flex-1 truncate rounded-lg px-3 py-2.5 text-sm select-all">
                {siteUrl.replace(/^https?:\/\//, '')}
                {linkPath}
              </p>
              <ShareButton title={eventTitle} path={linkPath} className="h-10 rounded-lg" />
            </div>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="list-heading" className="flex flex-col gap-1">
        <h2 id="list-heading" className="font-display text-lg font-bold">
          On the list
        </h2>
        {viewerIsHost ? (
          <p className="text-muted-foreground text-sm">
            Admins invite and remove guests and share the private link. Pick up to{' '}
            {EVENT_MAX_ADMINS}.
          </p>
        ) : null}
        <ul className="mt-2 flex flex-col">
          <GuestRow person={host} tags={['Host']} />
          {guests.map((g) => {
            // The host removes anyone and picks admins; an admin removes guests who aren't admins.
            const canRemove = viewerIsHost || !g.isAdmin;
            return (
              <GuestRow
                key={g.id}
                person={g}
                tags={[g.isAdmin ? 'Admin' : null, g.going ? 'Going' : null]}
              >
                {canRemove ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-10 rounded-full"
                        aria-label={`Manage ${g.display_name}`}
                        disabled={pending}
                      >
                        <MoreHorizontalIcon className="size-5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      {viewerIsHost && (g.isAdmin || admins < EVENT_MAX_ADMINS) ? (
                        <DropdownMenuItem
                          onSelect={() =>
                            run(
                              () => setGuestAdmin({ eventId, userId: g.id, admin: !g.isAdmin }),
                              g.isAdmin
                                ? `${g.display_name} isn’t an admin now`
                                : `${g.display_name} is an admin`,
                            )
                          }
                        >
                          <ShieldIcon /> {g.isAdmin ? 'Remove as admin' : 'Make admin'}
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                        onSelect={() => {
                          if (
                            !window.confirm(
                              `Remove ${g.display_name}? They won’t see the event any more, and their RSVP goes.`,
                            )
                          )
                            return;
                          run(() => removeGuest({ eventId, userId: g.id }), 'Removed');
                        }}
                      >
                        <UserMinusIcon /> Remove from event
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </GuestRow>
            );
          })}
        </ul>
        {guests.length === 0 ? (
          <p className="text-muted-foreground pt-2 text-sm">
            Nobody’s invited yet. Only the people on this list see the event.
          </p>
        ) : null}
      </section>
    </div>
  );
}

function GuestRow({
  person,
  tags,
  children,
}: {
  person: Person;
  tags: (string | null)[];
  children?: React.ReactNode;
}) {
  return (
    <li className="flex min-h-14 items-center gap-3 py-1.5">
      <UserAvatar
        name={person.display_name}
        path={person.avatar_path}
        badge={person.badge}
        className="size-10"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{person.display_name}</span>
        <span className="text-muted-foreground block truncate text-sm">@{person.username}</span>
      </span>
      {tags.filter(Boolean).map((tag) => (
        <span
          key={tag}
          className="bg-muted text-muted-foreground inline-flex h-6 shrink-0 items-center rounded-full px-2 text-xs font-semibold"
        >
          {tag}
        </span>
      ))}
      {children}
    </li>
  );
}

'use client';

import Link from 'next/link';
import { type FormEvent, type ReactNode, useState, useTransition } from 'react';
import { CheckIcon, LinkIcon, SearchIcon, Share2Icon } from 'lucide-react';
import { toast } from 'sonner';
import type { PostAuthor } from '@carza/db';
import { LIMITS, type SharedKind } from '@carza/shared';
import { pathOf } from '@/components/feed/post-kind';
import { UserAvatar } from '@/components/feed/user-avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { loadPeopleToSendTo, shareInMessages } from '@/lib/actions/messages';
import { copyLink, shareLink } from '@/lib/share';

type Item = { kind: SharedKind; id: string };

/**
 * What a member's Share button opens (Mahdy, 2026-12-22): send a post, a reel or an event to people
 * they follow, who get it in Messages. Copying its link and the phone's share menu are at the bottom.
 */
export function ShareSheet({
  item,
  title,
  children,
}: {
  /** Null for a visitor: there is no sheet then, only the button. */
  item: Item | null;
  /** What the phone's share menu calls it. */
  title?: string;
  /** The button that opens the sheet. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<PostAuthor[] | 'failed' | null>(null);
  if (!item) return children;

  async function load() {
    setPeople(null);
    // Rejects when the connection is lost.
    const result = await loadPeopleToSendTo().catch(() => null);
    setPeople(result?.ok ? result.data : 'failed');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load();
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        // The sheet itself: while the people load, the first thing in it to focus is at the bottom.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        className="h-[75dvh] gap-0 p-0 outline-none sm:h-[70dvh] sm:pb-0"
      >
        <DialogTitle className="px-5 py-4 text-base">Send to</DialogTitle>
        {people === null ? (
          <div className="flex-1 px-5" role="status" aria-label="Loading">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex h-14 items-center gap-3">
                <Skeleton className="size-10 rounded-full" />
                <Skeleton className="h-4 w-36" />
              </div>
            ))}
          </div>
        ) : people === 'failed' ? (
          <Note text="Couldn’t load the people you follow.">
            <Button type="button" variant="outline" className="rounded-full" onClick={load}>
              Try again
            </Button>
          </Note>
        ) : people.length ? (
          <SendTo item={item} people={people} onSent={() => setOpen(false)} />
        ) : (
          <Note text="You don’t follow anyone yet. Follow people to send them posts, reels and events.">
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/explore">Find people</Link>
            </Button>
          </Note>
        )}
        <OtherWays path={pathOf(item.kind, item.id)} title={title} />
      </DialogContent>
    </Dialog>
  );
}

function Note({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
      <p className="text-muted-foreground text-[15px]">{text}</p>
      {children}
    </div>
  );
}

/** The people, with a search box; once someone is picked, a note and Send. */
function SendTo({
  item,
  people,
  onSent,
}: {
  item: Item;
  people: PostAuthor[];
  onSent: () => void;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<PostAuthor[]>([]);
  const [note, setNote] = useState('');
  const [sending, startSending] = useTransition();
  const wanted = query.trim().replace(/^@/, '').toLowerCase();
  const shown = people.filter((p) =>
    [p.display_name, p.username].some((name) => name.toLowerCase().includes(wanted)),
  );
  const full = picked.length === LIMITS.shareMaxPeople;

  function send(event: FormEvent) {
    event.preventDefault();
    startSending(async () => {
      const to = picked.map((p) => p.id);
      const result = await shareInMessages({ ...item, to, note }).catch(() => null);
      if (!result?.ok) {
        toast.error(result?.error.message ?? 'Couldn’t send. Try again.');
        return;
      }
      toast.success(
        `Sent to ${picked.length === 1 ? picked[0]?.display_name : `${picked.length} people`}`,
      );
      onSent();
    });
  }

  return (
    <>
      <label className="relative mx-4 mb-2 block">
        <span className="sr-only">Search people you follow</span>
        <SearchIcon
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
          aria-hidden
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
          autoComplete="off"
          className="bg-muted/60 focus-visible:ring-ring/50 h-11 w-full rounded-full pr-4 pl-11 text-base outline-none focus-visible:ring-[3px]"
        />
      </label>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-1" aria-label="People you follow">
        {shown.map((person) => {
          const on = picked.includes(person);
          return (
            <li key={person.id}>
              <label className="hover:bg-accent/60 has-[:focus-visible]:ring-ring/50 relative flex min-h-14 items-center gap-3 rounded-xl px-3 py-1.5 has-[:disabled]:opacity-50 has-[:focus-visible]:ring-[3px]">
                <UserAvatar
                  name={person.display_name}
                  path={person.avatar_path}
                  badge={person.badge}
                  className="size-10"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{person.display_name}</span>
                  <span className="text-muted-foreground block truncate text-sm">
                    @{person.username}
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="peer checked:border-primary checked:bg-primary size-6 shrink-0 appearance-none rounded-full border-2 outline-none"
                  checked={on}
                  disabled={full && !on}
                  onChange={() =>
                    setPicked(on ? picked.filter((p) => p !== person) : [...picked, person])
                  }
                />
                <CheckIcon
                  aria-hidden
                  className="text-primary-foreground pointer-events-none absolute right-4 size-4 opacity-0 peer-checked:opacity-100"
                />
              </label>
            </li>
          );
        })}
        {shown.length ? null : (
          <li className="text-muted-foreground px-3 py-8 text-center text-[15px]">
            Nobody you follow matches “{query.trim()}”.
          </li>
        )}
      </ul>
      {picked.length ? (
        <form method="post" onSubmit={send} className="flex flex-col gap-2 border-t px-4 py-3">
          <label>
            <span className="sr-only">Message</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={LIMITS.messageMaxLength}
              placeholder="Write a message…"
              autoComplete="off"
              enterKeyHint="send"
              className="bg-muted/60 focus-visible:ring-ring/50 h-11 w-full rounded-full px-4 text-base outline-none focus-visible:ring-[3px]"
            />
          </label>
          {full ? (
            <p className="text-muted-foreground text-center text-sm">
              You can send to {LIMITS.shareMaxPeople} people at a time.
            </p>
          ) : null}
          <Button type="submit" size="lg" disabled={sending} className="rounded-full">
            {sending ? 'Sending…' : picked.length === 1 ? 'Send' : `Send to ${picked.length}`}
          </Button>
        </form>
      ) : null}
    </>
  );
}

function OtherWays({ path, title }: { path: string; title?: string }) {
  return (
    <div className="flex gap-2 border-t px-4 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
      <DialogClose asChild>
        <Button variant="ghost" className="h-11 flex-1" onClick={() => copyLink(path)}>
          <LinkIcon /> Copy link
        </Button>
      </DialogClose>
      {'share' in navigator ? (
        <DialogClose asChild>
          <Button variant="ghost" className="h-11 flex-1" onClick={() => shareLink(path, title)}>
            <Share2Icon /> More options
          </Button>
        </DialogClose>
      ) : null}
    </div>
  );
}

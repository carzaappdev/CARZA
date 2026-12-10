import Link from 'next/link';
import { SearchIcon } from 'lucide-react';
import { getUnreadCount, getUnreadMessageCount } from '@carza/db';
import { visibleNotificationTypes } from '@carza/shared';
import { InboxButton } from '@/components/messages/inbox-button';
import { NotificationBell } from '@/components/notifications/bell';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Button } from '@/components/ui/button';
import { getDealerDoor } from '@/lib/dealer-door';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { AccountMenu } from './account-menu';
import { HeaderBrand } from './header-brand';
import { TabLinks } from './tab-links';

export async function Header() {
  const viewer = await getViewer();
  const supabase = viewer ? await createClient() : null;
  const [unread, unreadMessages, dealer] = supabase
    ? await Promise.all([
        getUnreadCount(supabase, visibleNotificationTypes(FULL_EXPERIENCE)).catch(() => 0),
        getUnreadMessageCount(supabase).catch(() => 0),
        getDealerDoor(),
      ])
    : [0, 0, null];
  return (
    <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-40 border-b backdrop-blur">
      {/* Under 360px the brand and four buttons only fit with tighter gaps. The middle column is empty on
          phones, so its gaps can shrink without anything moving. */}
      <div className="mx-auto grid h-14 max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-1.5 px-4 max-[359px]:px-3 sm:px-6 md:h-16 md:gap-3">
        <HeaderBrand
          compact={viewer !== null}
          creator={viewer?.isCreator ?? false}
          username={viewer?.username ?? null}
        />
        <nav aria-label="Main" className="hidden md:block">
          <TabLinks
            variant="header"
            creator={viewer?.isCreator ?? false}
            username={viewer?.username ?? null}
            dealershipId={dealer?.id ?? null}
          />
        </nav>
        <div className="col-start-3 flex items-center justify-end gap-2 max-[359px]:gap-1">
          <Link
            href="/explore"
            aria-label="Search people and tags"
            className="hover:bg-accent focus-visible:ring-ring/50 grid size-10 place-items-center rounded-full border outline-none focus-visible:ring-[3px]"
          >
            <SearchIcon className="size-5" aria-hidden />
          </Link>
          {/* Phones have little room up here; the theme picker is also in Settings. The full experience
              keeps appearance in Settings only. */}
          {FULL_EXPERIENCE ? null : (
            <span className="hidden sm:contents">
              <ThemeToggle />
            </span>
          )}
          {viewer ? (
            <>
              <InboxButton initialCount={unreadMessages} viewerId={viewer.id} />
              <NotificationBell initialCount={unread} />
              <AccountMenu viewer={viewer} />
            </>
          ) : (
            <Button asChild size="sm" className="rounded-full">
              <Link href="/sign-in">Sign in</Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}

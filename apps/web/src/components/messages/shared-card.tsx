import Image from 'next/image';
import Link from 'next/link';
import type { SharedView } from '@carza/db';
import { EventCard } from '@/components/events/event-card';
import { pathOf } from '@/components/feed/post-kind';
import { UserAvatar } from '@/components/feed/user-avatar';
import { ReelPreview } from '@/components/reels/reel-preview';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';

/** A post, a reel or an event sent in a message, small. It opens what was sent. */
export function SharedCard({ shared }: { shared: SharedView }) {
  if (!shared.item)
    return (
      <p className="text-muted-foreground rounded-[20px] border px-3.5 py-2 text-[15px]">
        This {shared.kind} isn’t available.
      </p>
    );
  if (shared.kind === 'event')
    return (
      <div className="w-64 max-w-full">
        <EventCard event={shared.item} />
      </div>
    );
  const { author, body, video, photos } = shared.item;
  const picture = video ?? photos[0];
  return (
    <Link
      href={pathOf(shared.kind, shared.item.id)}
      className="bg-card focus-visible:ring-ring/50 block w-64 max-w-full overflow-hidden rounded-[20px] border outline-none focus-visible:ring-[3px]"
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <UserAvatar
          name={author.display_name}
          path={author.avatar_path}
          badge={author.badge}
          className="size-7"
        />
        <span className="truncate text-sm font-semibold">{author.display_name}</span>
      </div>
      {picture ? (
        // At its own shape, but no taller than 4:5: a whole reel would fill the screen.
        <div
          className="bg-muted relative"
          style={{ aspectRatio: Math.max(picture.width / picture.height, 0.8) }}
        >
          {'path' in picture ? (
            <Image
              src={publicStorageUrl('post-photos', picture.path)}
              alt=""
              fill
              sizes="256px"
              className="object-cover"
            />
          ) : (
            <ReelPreview reel={picture} playing={false} sizes="256px" />
          )}
        </div>
      ) : null}
      {body ? (
        <p
          className={cn(
            'mb-2.5 line-clamp-3 px-3 text-[15px] leading-snug break-words whitespace-pre-wrap',
            picture && 'mt-2',
          )}
        >
          {body}
        </p>
      ) : null}
    </Link>
  );
}

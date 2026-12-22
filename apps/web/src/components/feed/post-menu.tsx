'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { LinkIcon, MoreHorizontalIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSafetyActions } from '@/components/safety/use-safety-actions';
import { deletePost } from '@/lib/actions/posts';
import { deleteReel } from '@/lib/actions/reels';
import { pathOf, type PostKind } from './post-kind';

export function PostMenu({
  kind,
  id,
  author,
  viewerId,
  onDeleted,
}: {
  kind: PostKind;
  id: string;
  author: { id: string; username: string };
  viewerId: string | null;
  /** Called when the post leaves this list (deleted, or its author blocked). */
  onDeleted?: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const pathname = usePathname();
  const path = pathOf(kind, id);
  const isOwn = author.id === viewerId;
  const safety = useSafetyActions({
    targetType: kind,
    targetId: id,
    owner: author,
    viewerId,
    onBlocked: () => {
      if (pathname === path) return router.replace('/');
      onDeleted?.();
      router.refresh();
    },
  });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 relative z-10 -mt-2 -mr-2 grid size-9 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
          aria-label="More"
          disabled={pending}
        >
          <MoreHorizontalIcon className="size-5" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onSelect={async () => {
              try {
                await navigator.clipboard.writeText(`${window.location.origin}${path}`);
                toast.success('Link copied');
              } catch {
                toast.error('Couldn’t copy the link');
              }
            }}
          >
            <LinkIcon /> Copy link
          </DropdownMenuItem>
          {isOwn ? (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive [&_svg]:text-destructive"
              onSelect={() => {
                if (!window.confirm(`Delete this ${kind}? This can’t be undone.`)) return;
                startTransition(async () => {
                  const result = await (kind === 'reel'
                    ? deleteReel({ reelId: id })
                    : deletePost({ postId: id }));
                  if (!result.ok) {
                    toast.error(result.error.message);
                    return;
                  }
                  toast.success(kind === 'reel' ? 'Reel deleted' : 'Post deleted');
                  if (onDeleted) onDeleted();
                  // On the post's own page there's nothing left to show.
                  else if (pathname === path) router.replace('/');
                  else router.refresh();
                });
              }}
            >
              <Trash2Icon /> Delete
            </DropdownMenuItem>
          ) : null}
          {safety.items}
        </DropdownMenuContent>
      </DropdownMenu>
      {safety.dialog}
    </>
  );
}

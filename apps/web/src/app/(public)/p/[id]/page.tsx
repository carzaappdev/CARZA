import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { MessageCircleIcon } from 'lucide-react';
import { z } from 'zod';
import { getPost, getReplies } from '@carza/db';
import { BackHeader } from '@/components/feed/back-header';
import { Composer } from '@/components/feed/composer';
import { JoinOrSignIn } from '@/components/layout/join-or-sign-in';
import { PostCard } from '@/components/feed/post-card';
import { getUser } from '@/lib/auth';
import { publicStorageUrl } from '@/lib/storage';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

type Props = { params: Promise<{ id: string }> };

const loadPost = cache(async (id: string) => {
  if (!z.guid().safeParse(id).success) return null;
  const user = await getUser();
  return getPost(await createClient(), id, user?.id ?? null);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await loadPost((await params).id);
  if (!post) return { title: 'Post not found' };
  const text = post.body || 'Photo';
  const title = `${post.author.display_name}: “${text.length > 60 ? `${text.slice(0, 57)}…` : text}”`;
  const description = post.body.slice(0, 200) || undefined;
  const photo = post.photos[0];
  return {
    title,
    description,
    // A photo post previews with its first photo; text posts keep the site card.
    ...(photo && {
      openGraph: {
        title,
        description,
        type: 'article',
        images: [
          {
            url: publicStorageUrl('post-photos', photo.path),
            width: photo.width,
            height: photo.height,
          },
        ],
      },
    }),
  };
}

export default async function PostPage({ params }: Props) {
  const { id } = await params;
  const post = await loadPost(id);
  if (!post) notFound();

  const supabase = await createClient();
  const viewer = await getViewer();
  const viewerId = viewer?.id ?? null;
  const [parent, replies] = await Promise.all([
    post.replyToId ? getPost(supabase, post.replyToId, viewerId) : null,
    getReplies(supabase, post.id, viewerId),
  ]);

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      <BackHeader title="Thread" />
      {parent ? <PostCard post={parent} viewerId={viewerId} connector /> : null}
      <div className="border-b">
        {/* Without a parent above (a reel comment, or a reply whose post is hidden), say what it answers. */}
        <PostCard post={post} viewerId={viewerId} size="lg" showReplyContext={!parent} />
      </div>

      <div id="reply" className="scroll-mt-32">
        {viewer ? (
          <Composer
            viewer={viewer}
            replyToId={post.id}
            placeholder={`Reply to ${post.author.display_name}…`}
          />
        ) : (
          <JoinOrSignIn
            what="join the conversation"
            next={`/p/${post.id}`}
            className="border-b px-4 py-4"
          />
        )}
      </div>

      {replies.length > 0 ? (
        <section aria-label="Replies">
          <ul>
            {replies.map((reply) => (
              <li key={reply.id}>
                <PostCard post={reply} viewerId={viewerId} />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="text-muted-foreground flex flex-col items-center gap-2 px-6 py-12 text-center text-sm">
          <MessageCircleIcon className="size-6" aria-hidden />
          No replies yet. Start the conversation.
        </div>
      )}
    </div>
  );
}

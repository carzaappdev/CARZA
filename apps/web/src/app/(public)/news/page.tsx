import type { Metadata } from 'next';
import { NewspaperIcon } from 'lucide-react';
import { getOfficialPosts } from '@carza/db';
import { EmptyState } from '@/components/feedback/empty-state';
import { PostCard } from '@/components/feed/post-card';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = { title: 'News' };

/**
 * News (full experience only; see lib/stage). For now it is posts from Carza's official accounts,
 * nothing more: no outside news source is connected, and nothing here is made up to look like one.
 */
export default async function NewsPage() {
  const viewer = await getViewer();
  const posts = await getOfficialPosts(await createClient(), viewer?.id ?? null);
  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      <header className="border-b px-4 py-4">
        <h1 className="font-display text-2xl font-bold tracking-tight">News</h1>
        <p className="text-muted-foreground mt-1 text-sm">Updates from the Carza team.</p>
      </header>
      {posts.length ? (
        posts.map((post) => <PostCard key={post.id} post={post} viewerId={viewer?.id ?? null} />)
      ) : (
        <div className="p-4">
          <EmptyState
            Icon={NewspaperIcon}
            title="No news yet"
            body="Posts from Carza’s official account will show up here. Car news from outside sources isn’t connected yet."
          />
        </div>
      )}
    </div>
  );
}

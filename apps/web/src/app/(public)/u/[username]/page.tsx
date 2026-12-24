import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import {
  CameraIcon,
  CarFrontIcon,
  ClapperboardIcon,
  LayersIcon,
  MapPinIcon,
  MessagesSquareIcon,
  PencilIcon,
  PlusIcon,
} from 'lucide-react';
import {
  getCollections,
  getGarage,
  getProfile,
  getProfilePosts,
  getProfileReels,
  getSuspensions,
} from '@carza/db';
import { countLabel, formatCount, primaryCar, twoDigits } from '@carza/shared';
import { CollectionCards } from '@/components/collections/collection-card';
import { CollectionDialog } from '@/components/collections/collection-dialog';
import { EmptyState } from '@/components/feedback/empty-state';
import { FollowButton } from '@/components/feed/follow-button';
import { PostCard } from '@/components/feed/post-card';
import { RichText } from '@/components/feed/rich-text';
import { UserAvatar } from '@/components/feed/user-avatar';
import { CreatorToggle } from '@/components/founders/creator-toggle';
import { FeatureToggle } from '@/components/founders/feature-toggle';
import { ProfileBadges } from '@/components/founders/founder-badge';
import { VerifiedToggle } from '@/components/founders/verified-toggle';
import { ShareButton } from '@/components/listings/share-button';
import { MessageButton } from '@/components/messages/message-button';
import { CreatorBadge } from '@/components/profile/creator-badge';
import { GarageGrid } from '@/components/profile/garage-grid';
import { ProfileAbout } from '@/components/profile/profile-about';
import { coverControl, ProfileCover } from '@/components/profile/profile-cover';
import { ProfileStats } from '@/components/profile/profile-stats';
import { PostKinds, ProfileTabs } from '@/components/profile/profile-tabs';
import { SectionRow } from '@/components/profile/section-row';
import { ProfileReelGrid } from '@/components/reels/profile-reel-grid';
import { SafetyMenu } from '@/components/safety/safety-menu';
import { SuspendButton, SuspendedNotice } from '@/components/safety/suspension';
import { UnblockButton } from '@/components/safety/unblock-button';
import { Button } from '@/components/ui/button';
import { getUser, isAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { publicStorageUrl } from '@/lib/storage';
import { createClient } from '@/lib/supabase/server';

type Props = {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
};

const POST_KINDS = ['posts', 'replies', 'reels'] as const;
const KIND_LABELS = { posts: 'Posts', replies: 'Replies', reels: 'Reels' } as const;

const overline = 'text-muted-foreground text-[10px] font-bold tracking-[0.105em] uppercase';
const textAction =
  'focus-visible:ring-ring/50 shrink-0 rounded-md px-1 py-1 text-xs font-semibold outline-none hover:underline focus-visible:ring-[3px]';

const loadProfile = cache(async (username: string) => {
  if (!/^[a-z0-9_]{3,30}$/.test(username)) return null;
  const user = await getUser();
  return getProfile(await createClient(), username, user?.id ?? null);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const profile = await loadProfile((await params).username);
  if (!profile) return { title: 'Profile not found' };
  const title = `${profile.display_name} (@${profile.username})`;
  const description = profile.bio ?? `${profile.display_name} is on Carza.`;
  return {
    title,
    description,
    ...(profile.avatar_path && {
      openGraph: {
        title,
        description,
        type: 'profile',
        username: profile.username,
        images: [publicStorageUrl('avatars', profile.avatar_path)],
      },
      twitter: { card: 'summary' },
    }),
  };
}

export default async function ProfilePage({ params, searchParams }: Props) {
  const { username } = await params;
  const profile = await loadProfile(username);
  if (!profile) notFound();

  // Approved Creators show Collections where everyone else shows My Garage (full experience only).
  const creator = FULL_EXPERIENCE && profile.creator_at !== null;
  const tabParam = (await searchParams).tab;
  const kind = POST_KINDS.find((k) => k === tabParam);
  const tab = kind ? 'posts' : tabParam === 'about' ? 'about' : 'main';

  const user = await getUser();
  const viewerId = user?.id ?? null;
  const isOwn = viewerId === profile.id;
  const base = `/u/${profile.username}`;
  const supabase = await createClient();
  const [posts, reels, garage, collections, admin, invites] = await Promise.all([
    kind && kind !== 'reels' ? getProfilePosts(supabase, profile.id, kind, viewerId) : [],
    kind === 'reels' || tab === 'main' ? getProfileReels(supabase, profile.id) : [],
    creator ? [] : getGarage(supabase, profile.id),
    creator ? getCollections(supabase, profile.id) : [],
    viewerId && !isOwn ? isAdmin() : false,
    isOwn && tab === 'about' ? supabase.rpc('my_invite_count').then((r) => r.data ?? 0) : 0,
  ]);
  const [suspension] = admin ? await getSuspensions(supabase, profile.id) : [];
  const lead = collections.find((c) => c.coverPath);
  const leadPhoto = lead?.sidePath ?? lead?.coverPath;
  // The member's own banner wins. A Creator without one shows a photo from their lead collection.
  const cover = profile.cover_path
    ? publicStorageUrl('avatars', profile.cover_path)
    : leadPhoto
      ? publicStorageUrl('post-photos', leadPhoto)
      : null;
  // The Primary vehicle belongs to the full experience, and is only known on your own profile.
  const primaryId =
    FULL_EXPERIENCE && isOwn
      ? (primaryCar(garage, user?.user_metadata.primary_car_id)?.id ?? null)
      : null;
  const place = profile.city
    ? profile.region
      ? `${profile.city}, ${profile.region}`
      : profile.city
    : null;
  const firstName = profile.display_name.split(/\s+/)[0] ?? profile.display_name;

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      <header className="px-4 pt-3.5">
        <div className="mb-3 flex min-h-11 items-center justify-between">
          <p className={overline}>Public profile</p>
          {profile.viewerBlocked ? null : (
            <SafetyMenu
              targetType="user"
              targetId={profile.id}
              owner={profile}
              viewerId={viewerId}
              className="-mr-2"
            />
          )}
        </div>
        {suspension ? <SuspendedNotice userId={profile.id} suspension={suspension} /> : null}
        <ProfileCover
          creator={creator}
          photoUrl={cover}
          frame={
            profile.cover_path
              ? { x: profile.cover_x, y: profile.cover_y, zoom: profile.cover_zoom }
              : undefined
          }
        >
          {isOwn ? (
            <Link href="/account/settings" className={coverControl}>
              <CameraIcon className="size-4" aria-hidden />
              {profile.cover_path ? 'Change banner' : 'Add a banner'}
            </Link>
          ) : null}
        </ProfileCover>
        <div className="flex items-start justify-between gap-2">
          <UserAvatar
            name={profile.display_name}
            path={profile.avatar_path}
            badge={profile.badge}
            large
            className="border-background relative z-10 -mt-[34px] ml-3.5 size-[72px] border-4 max-[340px]:size-[65px]"
          />
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            {isOwn ? (
              <Button asChild size="sm" className="rounded-full">
                <Link href="/account/settings">
                  Edit profile <PencilIcon />
                </Link>
              </Button>
            ) : profile.viewerBlocked ? (
              <UnblockButton userId={profile.id} username={profile.username} />
            ) : suspension ? null : (
              <>
                <FollowButton
                  userId={profile.id}
                  following={profile.viewerFollows}
                  followsYou={profile.followsViewer}
                  signedIn={viewerId !== null}
                  size="sm"
                  className="rounded-full"
                />
                <MessageButton
                  userId={profile.id}
                  signedIn={viewerId !== null}
                  className="h-9 rounded-full px-3"
                />
              </>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2 px-0.5 pt-2">
          <div>
            {creator ? <CreatorBadge /> : null}
            <h1 className="font-display mt-1 text-[25px] leading-tight font-bold tracking-tight break-words max-[340px]:text-[23px]">
              {profile.display_name}
            </h1>
            <p className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm">
              <span className="truncate">@{profile.username}</span>
              {profile.followsViewer ? (
                <span className="bg-muted text-foreground shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium">
                  Follows you
                </span>
              ) : null}
            </p>
          </div>
          <ProfileBadges
            foundingNumber={profile.founding_number}
            featured={profile.featured_at !== null}
          />
          {admin ? (
            <div className="flex flex-wrap gap-2">
              <FeatureToggle userId={profile.id} featured={profile.featured_at !== null} />
              {/* The official account's white badge is its own; there is nothing to give or take. */}
              {profile.official ? null : (
                <VerifiedToggle userId={profile.id} verified={profile.verified_at !== null} />
              )}
              {FULL_EXPERIENCE ? (
                <CreatorToggle userId={profile.id} creator={profile.creator_at !== null} />
              ) : null}
              {profile.official || suspension ? null : (
                <SuspendButton userId={profile.id} username={profile.username} />
              )}
            </div>
          ) : null}
          {profile.bio ? (
            <p className="text-[15px] leading-[1.5] break-words whitespace-pre-wrap">
              <RichText text={profile.bio} />
            </p>
          ) : null}
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-sm">
            {place ? (
              <>
                <MapPinIcon className="size-3.5" aria-hidden />
                <span>{place}</span>
                <span aria-hidden>·</span>
              </>
            ) : null}
            <span>Joined {joinedLabel(profile.created_at)}</span>
          </p>
        </div>

        <ProfileStats
          stats={[
            {
              value: formatCount(profile.followerCount),
              label: profile.followerCount === 1 ? 'Follower' : 'Followers',
              href: `${base}/followers` as Route,
            },
            {
              value: formatCount(profile.followingCount),
              label: 'Following',
              href: `${base}/following` as Route,
            },
            creator
              ? {
                  value: twoDigits(collections.length),
                  label: collections.length === 1 ? 'Collection' : 'Collections',
                  href: base as Route,
                }
              : {
                  value: twoDigits(garage.length),
                  label: garage.length === 1 ? 'Vehicle' : 'Vehicles',
                  href: base as Route,
                },
          ]}
        />
        <ProfileTabs
          current={tab}
          tabs={[
            { key: 'main', label: creator ? 'Collections' : 'My Garage', href: base as Route },
            { key: 'posts', label: 'Posts', href: `${base}?tab=posts` as Route },
            { key: 'about', label: 'About', href: `${base}?tab=about` as Route },
          ]}
        />
      </header>

      {tab === 'main' ? (
        <div className="px-4 pb-8">
          {creator ? (
            <>
              <SectionRow
                title="Collections"
                summary={countLabel(collections.length, 'curated collection')}
                action={
                  isOwn ? (
                    <CollectionDialog>
                      <button type="button" className={textAction}>
                        + New collection
                      </button>
                    </CollectionDialog>
                  ) : undefined
                }
              />
              {collections.length ? (
                <CollectionCards collections={collections} />
              ) : (
                <EmptyState
                  Icon={LayersIcon}
                  title="No collections yet"
                  body={isOwn ? 'Create your first collection, then add its vehicles.' : undefined}
                />
              )}
            </>
          ) : (
            <>
              <SectionRow
                title="My Garage"
                summary="Vehicles shared by this member"
                action={
                  isOwn && garage.length ? (
                    <Link href="/account/garage" className={textAction}>
                      Manage garage
                    </Link>
                  ) : undefined
                }
              />
              {garage.length ? (
                <GarageGrid cars={garage} primaryId={primaryId} />
              ) : (
                <EmptyState
                  Icon={CarFrontIcon}
                  title="No vehicles yet"
                  body={isOwn ? 'Add the cars you drive, build or dream about.' : undefined}
                  action={
                    isOwn ? (
                      <Button asChild className="rounded-full">
                        <Link href="/account/garage/new">
                          <PlusIcon /> Add your car
                        </Link>
                      </Button>
                    ) : undefined
                  }
                />
              )}
            </>
          )}
          {/* Under Collections, or the garage of a member without them (Mahdy, 2026-12-22). */}
          {reels.length ? (
            <>
              <SectionRow
                title="Reels"
                summary="Short videos, newest first"
                action={
                  isOwn ? (
                    <Link href="/reels/new" className={textAction}>
                      + Post a reel
                    </Link>
                  ) : undefined
                }
              />
              <ProfileReelGrid reels={reels} className="gap-2 [&_a]:rounded-xl" />
            </>
          ) : null}
        </div>
      ) : null}

      {kind ? (
        <>
          <div className="px-4">
            <SectionRow title="Posts" summary={`From ${profile.display_name}`} />
            <PostKinds
              current={kind}
              kinds={POST_KINDS.map((k) => ({
                key: k,
                label: KIND_LABELS[k],
                href: `${base}?tab=${k}` as Route,
              }))}
            />
          </div>
          {kind === 'reels' ? (
            reels.length > 0 ? (
              <>
                {/* Theirs to add to: the button doesn't go once the first reel is up. */}
                {isOwn ? (
                  <div className="flex justify-end px-4 pb-3">
                    <Button asChild size="sm" variant="outline" className="rounded-full">
                      <Link href="/reels/new">
                        <PlusIcon /> Post a reel
                      </Link>
                    </Button>
                  </div>
                ) : null}
                <ProfileReelGrid reels={reels} />
              </>
            ) : (
              <div className="px-4 py-6">
                <EmptyState
                  Icon={ClapperboardIcon}
                  title="No reels yet"
                  body={isOwn ? 'Short videos you post show up here.' : undefined}
                  action={
                    isOwn ? (
                      <Button asChild className="rounded-full">
                        <Link href="/reels/new">Post a reel</Link>
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            )
          ) : posts.length > 0 ? (
            <ul className="border-t">
              {posts.map((post) => (
                <li key={post.id}>
                  <PostCard post={post} viewerId={viewerId} showReplyContext={kind === 'replies'} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 py-6">
              <EmptyState
                Icon={MessagesSquareIcon}
                title={kind === 'posts' ? 'No posts yet' : 'No replies yet'}
                body={isOwn ? 'Your posts show up here. Share your ride from the feed.' : undefined}
                action={
                  isOwn && kind === 'posts' ? (
                    <Button asChild className="rounded-full">
                      <Link href="/">Write a post</Link>
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )}
        </>
      ) : null}

      {tab === 'about' ? (
        <div className="px-4 pb-8">
          <ProfileAbout
            firstName={firstName}
            bio={profile.bio ? <RichText text={profile.bio} /> : null}
            facts={
              FULL_EXPERIENCE
                ? [
                    {
                      label: 'Account',
                      value: creator ? 'Approved Carza Creator' : 'Carza Member',
                    },
                    { label: 'Vehicle space', value: creator ? 'Collections' : 'My Garage' },
                    { label: 'Region', value: place ?? 'Not shared' },
                    {
                      label: 'Collection valuation',
                      value: creator ? 'Optional · owner-entered' : 'Not applicable',
                    },
                  ]
                : // The launch app has no Creators or Collections to mention.
                  [
                    { label: 'Region', value: place ?? 'Not shared' },
                    { label: 'Joined', value: joinedLabel(profile.created_at) },
                  ]
            }
          >
            {isOwn ? (
              <ShareButton
                title="Join me on Carza"
                path={`/join/${profile.username}`}
                label={invites ? `Invite friends · ${invites} joined` : 'Invite friends'}
                className="mt-2 w-full rounded-full"
              />
            ) : null}
          </ProfileAbout>
        </div>
      ) : null}
    </div>
  );
}

const joinedLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

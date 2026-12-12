import Image from 'next/image';
import type { ProfileBadge } from '@carza/shared';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || '?'
  );
}

const BADGE_LABEL: Record<ProfileBadge, string> = {
  official: 'Official Carza account',
  verified: 'Verified by Carza',
};

/**
 * The verified badge on the bottom right of a profile picture: white for the official Carza
 * account, blue for a member Carza has verified. It scales with the picture.
 */
function VerifiedBadge({ badge }: { badge: ProfileBadge }) {
  const official = badge === 'official';
  return (
    <svg
      viewBox="0 0 24 24"
      role="img"
      aria-label={BADGE_LABEL[badge]}
      data-badge={badge}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="absolute right-0 bottom-0 size-[clamp(9px,38%,24px)]"
    >
      <title>{BADGE_LABEL[badge]}</title>
      {/* The edge keeps the badge apart from the photo and from the page behind it, light or dark. */}
      <path
        d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"
        className={official ? 'fill-white stroke-black/45' : 'fill-[#1d9bf0] stroke-white'}
        strokeWidth={official ? 1.25 : 1.75}
      />
      <path
        d="m8.5 12.2 2.4 2.4 4.6-4.9"
        fill="none"
        className={official ? 'stroke-black' : 'stroke-white'}
        strokeWidth={2.6}
      />
    </svg>
  );
}

/**
 * A person's round photo, or their initials, with their verified badge if Carza gave them one.
 * `badge` is required so that no screen can leave it out: pass the profile's `badge`.
 */
export function UserAvatar({
  name,
  path,
  badge,
  large = false,
  className,
}: {
  name: string;
  path: string | null;
  badge: ProfileBadge | null;
  /** The 80px profile-header size. */
  large?: boolean;
  className?: string;
}) {
  return (
    // Nothing is clipped by the frame (the photo and the initials are round themselves), so the
    // badge can sit on the edge.
    <Avatar className={cn('overflow-visible', large ? 'size-20' : 'size-9', className)}>
      <AvatarFallback className={cn('bg-muted text-foreground', large && 'text-2xl')}>
        {initials(name)}
      </AvatarFallback>
      {/* Uploads are up to 2048px; the optimizer serves a tiny copy instead. Initials show underneath while it loads. */}
      {path ? (
        <Image
          src={publicStorageUrl('avatars', path)}
          alt=""
          fill
          sizes={large ? '80px' : '48px'}
          className="rounded-full object-cover"
        />
      ) : null}
      {badge ? <VerifiedBadge badge={badge} /> : null}
    </Avatar>
  );
}

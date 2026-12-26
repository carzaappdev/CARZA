import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { DownloadIcon, KeyRoundIcon, LogOutIcon } from 'lucide-react';
import { COVER_FRAME_DEFAULT, mutedPushCategories } from '@carza/shared';
import { DeleteAccount } from '@/components/account/delete-account';
import { HomeZip } from '@/components/account/home-zip';
import { SignOutForm } from '@/components/auth/sign-out-form';
import { PageHeader } from '@/components/layout/page-header';
import { ProfileForm } from '@/components/feed/profile-form';
import { EmailSettings } from '@/components/notifications/email-settings';
import { PushSettings } from '@/components/pwa/push-settings';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { BlockedList } from '@/components/safety/blocked-list';
import { ThemePicker } from '@/components/theme/theme-toggle';
import { Button } from '@/components/ui/button';
import { signOut } from '@/app/auth/actions';
import { signOutEverywhere } from '@/lib/actions/account';
import { requireUser, signedInUntilClose } from '@/lib/auth';
import { vapidPublicKey } from '@/lib/push';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const user = await requireUser('/account/settings');
  const supabase = await createClient();
  const [
    { data: profile },
    { data: blocks },
    { data: privateProfile },
    publicKey,
    { data: emailPrefs },
    untilClose,
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'display_name, username, bio, avatar_path, cover_path, cover_x, cover_y, cover_zoom, creator_at, city, region',
      )
      .eq('id', user.id)
      .single(),
    supabase
      .from('blocks')
      .select(
        'profile:profiles!blocks_blocked_id_fkey ( id, username, display_name, avatar_path, badge )',
      )
      .eq('blocker_id', user.id)
      .order('created_at', { ascending: false }),
    supabase
      .from('profile_private')
      .select('postal_code, push_muted')
      .eq('user_id', user.id)
      .maybeSingle(),
    vapidPublicKey(),
    // Asked for separately, and only in the full app: the launch app must keep working on a
    // database that doesn't have this column yet.
    FULL_EXPERIENCE
      ? supabase.from('profile_private').select('email_off').eq('user_id', user.id).maybeSingle()
      : Promise.resolve({ data: null }),
    signedInUntilClose(),
  ]);
  const providers = (user.app_metadata.providers as string[] | undefined) ?? [];
  const hasPassword = providers.includes('email');

  return (
    <>
      <PageHeader title="Settings" description="Your profile, account and privacy." />
      <Section id="profile" title="Profile">
        <ProfileForm
          creator={FULL_EXPERIENCE && profile?.creator_at != null}
          initial={{
            displayName: profile?.display_name ?? '',
            username: profile?.username ?? '',
            bio: profile?.bio ?? '',
            avatarPath: profile?.avatar_path ?? null,
            coverPath: profile?.cover_path ?? null,
          }}
          coverFrame={
            profile
              ? { x: profile.cover_x, y: profile.cover_y, zoom: profile.cover_zoom }
              : COVER_FRAME_DEFAULT
          }
        />
      </Section>

      <Section id="location" title="Location">
        <p className="text-muted-foreground -mt-1 text-sm">
          {profile?.city
            ? `Your profile shows ${profile.city}, ${profile.region}. We use your ZIP to find events near you.`
            : 'Add your ZIP to see events near you. Only your city shows on your profile.'}
        </p>
        <HomeZip initial={privateProfile?.postal_code ?? null} />
      </Section>

      <Section id="alerts" title="Notifications">
        <PushSettings
          publicKey={publicKey}
          untilClose={untilClose}
          initialMuted={mutedPushCategories(privateProfile?.push_muted ?? [])}
        />
        {/* Activity emails belong to the Marketplace, which the launch app doesn't have. */}
        {FULL_EXPERIENCE ? <EmailSettings initialOff={emailPrefs?.email_off ?? false} /> : null}
      </Section>

      <Section id="display" title="Display">
        <ThemePicker />
      </Section>

      <Section id="account" title="Account">
        <dl className="grid gap-1 text-[15px]">
          <dt className="text-muted-foreground text-sm">Email</dt>
          <dd className="truncate">{user.email}</dd>
          {providers.some((p) => p !== 'email') ? (
            <>
              <dt className="text-muted-foreground mt-2 text-sm">Signed in with</dt>
              <dd className="capitalize">{providers.filter((p) => p !== 'email').join(', ')}</dd>
            </>
          ) : null}
        </dl>
        <div className="flex flex-wrap gap-2">
          {hasPassword ? (
            <Button asChild variant="outline" className="rounded-xl">
              <Link href="/reset-password">
                <KeyRoundIcon aria-hidden /> Change password
              </Link>
            </Button>
          ) : null}
          <SignOutForm action={signOut}>
            <Button type="submit" variant="outline" className="rounded-xl">
              <LogOutIcon aria-hidden /> Sign out
            </Button>
          </SignOutForm>
          <SignOutForm action={signOutEverywhere}>
            <Button type="submit" variant="ghost" className="rounded-xl">
              Sign out of all devices
            </Button>
          </SignOutForm>
        </div>
      </Section>

      <Section id="blocked" title="Blocked accounts">
        <p className="text-muted-foreground -mt-1 text-sm">
          You and the people you block won’t see each other’s posts, reels, events or reviews.
        </p>
        <BlockedList initial={(blocks ?? []).flatMap((b) => (b.profile ? [b.profile] : []))} />
      </Section>

      <Section id="data" title="Your data">
        <p className="text-muted-foreground -mt-1 text-sm">
          Download your Carza data as a JSON file: your profile and settings, posts, reels, events,
          follows, garage, messages and notifications.
        </p>
        <Button asChild variant="outline" className="self-start rounded-xl">
          {/* A plain link: the route answers with a file download. */}
          <a href="/account/export" download>
            <DownloadIcon aria-hidden /> Download your data
          </a>
        </Button>
      </Section>

      <Section id="delete" title="Delete account">
        <p className="text-muted-foreground -mt-1 text-sm">
          Permanently delete your account and everything you’ve shared on Carza.
        </p>
        <DeleteAccount username={profile?.username ?? ''} />
      </Section>
    </>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-3 border-t pt-6">
      <h2 id={`${id}-heading`} className="font-display text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

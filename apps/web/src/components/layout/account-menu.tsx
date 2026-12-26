'use client';

import type { Route } from 'next';
import Link from 'next/link';
import {
  CalendarClockIcon,
  CarFrontIcon,
  FileTextIcon,
  HeartIcon,
  ImageOffIcon,
  LayersIcon,
  LifeBuoyIcon,
  LogOutIcon,
  MailIcon,
  SettingsIcon,
  ShieldAlertIcon,
  StoreIcon,
  TagIcon,
  UserIcon,
  UsersIcon,
  WrenchIcon,
} from 'lucide-react';
import { signOut } from '@/app/auth/actions';
import { SignOutForm } from '@/components/auth/sign-out-form';
import { UserAvatar } from '@/components/feed/user-avatar';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Viewer } from '@/lib/viewer';

export function AccountMenu({ viewer }: { viewer: Viewer }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Account menu" data-testid="account-link">
          <UserAvatar name={viewer.displayName} path={viewer.avatarPath} badge={viewer.badge} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate font-semibold">{viewer.displayName}</span>
          {viewer.username ? (
            <span className="text-muted-foreground block truncate text-xs">@{viewer.username}</span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {viewer.username ? (
            <DropdownMenuItem asChild>
              <Link href={`/u/${viewer.username}` as Route}>
                <UserIcon /> Your profile
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem asChild>
            <Link href="/account/garage">
              <CarFrontIcon /> My Garage
            </Link>
          </DropdownMenuItem>
          {/* An approved Creator's collections, a tab of their own until Events took it (2026-12-20). */}
          {FULL_EXPERIENCE && viewer.isCreator ? (
            <DropdownMenuItem asChild>
              <Link href="/account/collections">
                <LayersIcon /> Collections
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem asChild>
            <Link href="/account/settings">
              <SettingsIcon /> Settings
            </Link>
          </DropdownMenuItem>
          {/* A buyer's own Marketplace pages. Dealer Tools are never linked from here. */}
          {FULL_EXPERIENCE ? (
            <>
              <DropdownMenuItem asChild>
                <Link href="/account/saved">
                  <HeartIcon /> Saved cars
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/account/test-drives">
                  <CalendarClockIcon /> Test drives
                </Link>
              </DropdownMenuItem>
              {/* Selling is for members with Carza's badge: the page is listed for them, and
                  for a member who has cars there already. */}
              {viewer.sells ? (
                <DropdownMenuItem asChild>
                  <Link href="/account/listings">
                    <TagIcon /> Your listings
                  </Link>
                </DropdownMenuItem>
              ) : null}
            </>
          ) : null}
          {viewer.isAdmin ? (
            <DropdownMenuItem asChild>
              <Link href="/account/reports">
                <ShieldAlertIcon /> Reports
              </Link>
            </DropdownMenuItem>
          ) : null}
          {viewer.isAdmin ? (
            <DropdownMenuItem asChild>
              <Link href="/account/waitlist">
                <UsersIcon /> Waitlist
              </Link>
            </DropdownMenuItem>
          ) : null}
          {viewer.isAdmin && FULL_EXPERIENCE ? (
            <DropdownMenuItem asChild>
              <Link href="/account/dealer-applications">
                <StoreIcon /> Dealer applications
              </Link>
            </DropdownMenuItem>
          ) : null}
          {viewer.isAdmin && FULL_EXPERIENCE ? (
            <DropdownMenuItem asChild>
              <Link href="/account/shop-applications">
                <WrenchIcon /> Shop applications
              </Link>
            </DropdownMenuItem>
          ) : null}
          {viewer.isAdmin && FULL_EXPERIENCE ? (
            <DropdownMenuItem asChild>
              <Link href="/account/email-log">
                <MailIcon /> Email log
              </Link>
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/terms">
            <FileTextIcon /> Terms
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/privacy">
            <FileTextIcon /> Privacy
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/image-removal">
            <ImageOffIcon /> Image removal
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/support">
            <LifeBuoyIcon /> Support
          </Link>
        </DropdownMenuItem>
        <SignOutForm action={signOut}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOutIcon /> Sign out
            </button>
          </DropdownMenuItem>
        </SignOutForm>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

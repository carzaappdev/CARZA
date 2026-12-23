'use client';

import { Share2Icon } from 'lucide-react';
import type { SharedKind } from '@carza/shared';
import { useAccountPrompt } from '@/components/layout/account-prompt';
import { ShareSheet } from '@/components/messages/share-sheet';
import { Button } from '@/components/ui/button';
import { shareLink } from '@/lib/share';
import { FULL_EXPERIENCE } from '@/lib/stage';

/** Native share sheet on phones; copies the link elsewhere. */
export function ShareButton({
  title,
  className,
  path,
  label = 'Share',
  iconOnly = false,
  askToJoin,
  send,
}: {
  title: string;
  className?: string;
  /** Share this path on the site instead of the current page. */
  path?: string;
  label?: string;
  /** Show only the icon; `label` becomes its accessible name. */
  iconOnly?: boolean;
  /** A visitor sharing Community's content is asked to join first (the owner, 2026-12-17): where
   * joining or signing in comes back to. */
  askToJoin?: string;
  /** A member can send this to people they follow: the button opens the sheet for it. */
  send?: { kind: SharedKind; id: string };
}) {
  const [prompt, ask] = useAccountPrompt(askToJoin ?? null);
  const asks = askToJoin !== undefined && FULL_EXPERIENCE;
  const look = {
    type: 'button',
    variant: 'outline',
    size: iconOnly ? 'icon' : undefined,
    'aria-label': iconOnly ? label : undefined,
    className,
    children: (
      <>
        <Share2Icon />
        {iconOnly ? null : label}
      </>
    ),
  } as const;
  if (send)
    return (
      <ShareSheet item={send} title={title}>
        <Button {...look} />
      </ShareSheet>
    );
  return (
    <>
      <Button
        {...look}
        aria-haspopup={asks ? 'dialog' : undefined}
        onClick={() =>
          asks ? ask('share events') : shareLink(path ?? window.location.href, title)
        }
      />
      {asks ? prompt : null}
    </>
  );
}

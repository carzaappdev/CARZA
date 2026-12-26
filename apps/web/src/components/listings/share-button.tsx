'use client';

import { Share2Icon } from 'lucide-react';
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
  event,
}: {
  title: string;
  className?: string;
  /** Share this path on the site instead of the current page. */
  path?: string;
  label?: string;
  /** Show only the icon; `label` becomes its accessible name. */
  iconOnly?: boolean;
  /** An event's button: a member sends the event to people they follow, and in the full app a visitor
   * is asked to join first (the owner, 2026-12-17). */
  event?: { id: string; signedIn: boolean };
}) {
  const [prompt, ask] = useAccountPrompt(event ? `/events/${event.id}` : null);
  const sends = event?.signedIn;
  const asks = event && !sends && FULL_EXPERIENCE;
  return (
    <>
      <ShareSheet item={sends ? { kind: 'event', id: event.id } : null} title={title}>
        <Button
          type="button"
          variant="outline"
          size={iconOnly ? 'icon' : undefined}
          aria-label={iconOnly ? label : undefined}
          aria-haspopup={sends || asks ? 'dialog' : undefined}
          className={className}
          onClick={
            sends
              ? undefined
              : () => (asks ? ask('share events') : shareLink(path ?? window.location.href, title))
          }
        >
          <Share2Icon />
          {iconOnly ? null : label}
        </Button>
      </ShareSheet>
      {asks ? prompt : null}
    </>
  );
}

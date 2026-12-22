'use client';

import { Share2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { useAccountPrompt } from '@/components/layout/account-prompt';
import { Button } from '@/components/ui/button';
import { FULL_EXPERIENCE } from '@/lib/stage';

/** Native share sheet on phones; copies the link elsewhere. */
export function ShareButton({
  title,
  className,
  path,
  label = 'Share',
  iconOnly = false,
  askToJoin,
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
}) {
  const [prompt, ask] = useAccountPrompt(askToJoin ?? null);
  const asks = askToJoin !== undefined && FULL_EXPERIENCE;
  async function share() {
    const url = path ? new URL(path, window.location.origin).href : window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
      } catch {
        // The buyer closed the share sheet.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied');
    } catch {
      toast.error('Couldn’t copy the link');
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={iconOnly ? 'icon' : undefined}
        aria-label={iconOnly ? label : undefined}
        aria-haspopup={asks ? 'dialog' : undefined}
        className={className}
        onClick={asks ? () => ask('share events') : share}
      >
        <Share2Icon />
        {iconOnly ? null : label}
      </Button>
      {asks ? prompt : null}
    </>
  );
}

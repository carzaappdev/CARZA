import { toast } from 'sonner';

const linkTo = (path: string) => new URL(path, window.location.origin).href;

export async function copyLink(path: string) {
  try {
    await navigator.clipboard.writeText(linkTo(path));
    toast.success('Link copied');
  } catch {
    toast.error('Couldn’t copy the link');
  }
}

/** The phone's share menu. A browser without one copies the link instead. */
export async function shareLink(path: string, title?: string) {
  if (!navigator.share) return copyLink(path);
  try {
    await navigator.share({ url: linkTo(path), title });
  } catch {
    // Closed the share menu.
  }
}

'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { removePartPhotoAsCarza } from '@/lib/actions/shop';

/**
 * Carza's reviewer takes one of a shop's photos of a part down (see removePartPhotoAsCarza). The
 * server checks the admin again; the shop's record says who removed it.
 */
export function RemovePartPhotoButton({
  photoId,
  label,
}: {
  photoId: number;
  /** "photo 2 of COBB Accessport": named in the question and to screen readers. */
  label: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Remove ${label}`}
      className="focus-visible:ring-ring/50 hover:bg-accent rounded-lg border px-2.5 py-1 text-xs font-bold outline-none focus-visible:ring-[3px] disabled:opacity-60"
      onClick={() => {
        if (
          !window.confirm(
            `Take ${label} off CARZA? Its file is deleted. The shop is told nothing by itself: its record shows CARZA removed it.`,
          )
        )
          return;
        startTransition(async () => {
          const result = await removePartPhotoAsCarza({ photoId });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success('Photo removed.');
          router.refresh();
        });
      }}
    >
      {pending ? 'Removing…' : 'Remove photo'}
    </button>
  );
}

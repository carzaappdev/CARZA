'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { COVER_FRAME_DEFAULT, type CoverFrame } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { setCoverFrame } from '@/lib/actions/garage';
import { publicStorageUrl } from '@/lib/storage';
import { FramePad } from './frame-pad';

const same = (a: CoverFrame, b: CoverFrame) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;

/**
 * Frames a car's cover photo for its 16:9 card: drag to move it, pinch or use the slider to zoom.
 * Only three numbers are saved. The photo itself, and how it looks in the gallery, never change.
 */
export function CoverFramer({
  carId,
  path,
  initial,
}: {
  carId: string;
  path: string;
  initial: CoverFrame;
}) {
  const [saved, setSaved] = useState(initial);
  const [frame, setFrame] = useState(initial);
  const [pending, startTransition] = useTransition();
  function save() {
    startTransition(async () => {
      const result = await setCoverFrame({ carId, ...frame });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setSaved(frame);
      toast.success('Cover framing saved');
    });
  }

  return (
    <section aria-labelledby="cover-framing" className="flex flex-col gap-3">
      <div>
        <h2 id="cover-framing" className="font-display text-lg font-bold">
          Card cover
        </h2>
        <p className="text-muted-foreground text-sm">
          Drag the photo to position it and zoom to fit your car in the card. Your original photo
          isn’t changed.
        </p>
      </div>
      <FramePad src={publicStorageUrl('post-photos', path)} frame={frame} onChange={setFrame} />
      <div className="flex gap-2">
        <Button
          className="flex-1 rounded-full"
          disabled={pending || same(frame, saved)}
          onClick={save}
        >
          {pending ? 'Saving…' : 'Save framing'}
        </Button>
        <Button
          variant="outline"
          className="rounded-full"
          disabled={pending || same(frame, COVER_FRAME_DEFAULT)}
          onClick={() => setFrame(COVER_FRAME_DEFAULT)}
        >
          Reset
        </Button>
        <Button
          variant="ghost"
          className="rounded-full"
          disabled={pending || same(frame, saved)}
          onClick={() => setFrame(saved)}
        >
          Cancel
        </Button>
      </div>
    </section>
  );
}

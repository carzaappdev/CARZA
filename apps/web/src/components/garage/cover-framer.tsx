'use client';

import { useRef, useState, useTransition, type PointerEvent } from 'react';
import Image from 'next/image';
import { toast } from 'sonner';
import { COVER_FRAME_DEFAULT, COVER_ZOOM_MAX, type CoverFrame } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { setCoverFrame } from '@/lib/actions/garage';
import { publicStorageUrl } from '@/lib/storage';
import { coverFrameStyle } from './car-thumb';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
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
  const box = useRef<HTMLDivElement>(null);
  // Fingers (or the mouse) currently down on the photo.
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(e.pointerId);
    const el = box.current;
    if (!before || !el) return;
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const other = others[0]?.[1];
    if (other) {
      // Two fingers: the change in the distance between them is the change in zoom.
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (was > 0)
        setFrame((f) => ({ ...f, zoom: clamp((f.zoom * now) / was, 1, COVER_ZOOM_MAX) }));
      return;
    }
    // One finger: the photo follows it.
    const { width, height } = el.getBoundingClientRect();
    setFrame((f) => ({
      ...f,
      x: clamp(f.x - (e.clientX - before.x) / (width * f.zoom), 0, 1),
      y: clamp(f.y - (e.clientY - before.y) / (height * f.zoom), 0, 1),
    }));
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => pointers.current.delete(e.pointerId);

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
      <div
        ref={box}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="bg-muted relative aspect-video w-full cursor-grab touch-none overflow-hidden rounded-2xl border select-none active:cursor-grabbing"
      >
        <Image
          src={publicStorageUrl('post-photos', path)}
          alt="Cover photo preview"
          fill
          sizes="(min-width: 640px) 600px, 100vw"
          draggable={false}
          className="pointer-events-none object-cover"
          style={coverFrameStyle(frame)}
        />
      </div>
      <label className="flex items-center gap-3 text-sm font-medium">
        Zoom
        <input
          type="range"
          min={1}
          max={COVER_ZOOM_MAX}
          step={0.01}
          value={frame.zoom}
          onChange={(e) => setFrame((f) => ({ ...f, zoom: Number(e.target.value) }))}
          className="accent-foreground h-11 flex-1"
        />
      </label>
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

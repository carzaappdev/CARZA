'use client';

import { useRef, type PointerEvent } from 'react';
import { COVER_ZOOM_MAX, type CoverFrame } from '@carza/shared';
import { coverFrameStyle } from './car-thumb';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * A 16:9 preview of a cover photo that can be positioned: drag with one finger to move it, pinch with
 * two (or use the slider) to zoom. It only reports numbers; the photo itself is never changed.
 */
export function FramePad({
  src,
  frame,
  onChange,
}: {
  src: string;
  frame: CoverFrame;
  onChange: (next: CoverFrame) => void;
}) {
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
    const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (other) {
      // Two fingers: the change in the distance between them is the change in zoom.
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (was > 0) onChange({ ...frame, zoom: clamp((frame.zoom * now) / was, 1, COVER_ZOOM_MAX) });
      return;
    }
    // One finger: the photo follows it.
    const { width, height } = el.getBoundingClientRect();
    onChange({
      ...frame,
      x: clamp(frame.x - (e.clientX - before.x) / (width * frame.zoom), 0, 1),
      y: clamp(frame.y - (e.clientY - before.y) / (height * frame.zoom), 0, 1),
    });
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => pointers.current.delete(e.pointerId);

  return (
    <>
      <div
        ref={box}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="bg-muted relative aspect-video w-full cursor-grab touch-none overflow-hidden rounded-2xl select-none active:cursor-grabbing"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- may be a local preview of a new upload */}
        <img
          src={src}
          alt="Cover photo preview"
          draggable={false}
          className="pointer-events-none absolute inset-0 size-full object-cover"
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
          onChange={(e) => onChange({ ...frame, zoom: Number(e.target.value) })}
          className="accent-foreground h-11 flex-1"
        />
      </label>
    </>
  );
}

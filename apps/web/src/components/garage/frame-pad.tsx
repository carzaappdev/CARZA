'use client';

import { useEffect, useRef, type PointerEvent } from 'react';
import { COVER_ZOOM_MAX, type CoverFrame } from '@carza/shared';
import { cn } from '@/lib/utils';
import { coverFrameStyle } from './car-thumb';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * Makes a box that shows a photo adjustable: drag with one finger to move the photo, pinch with two
 * to zoom. Spread what it returns on the box. It only reports numbers; the photo itself is never
 * changed. A press that starts on a control inside the box (a button, a link) is left to that control.
 */
export function useFramePad(frame: CoverFrame, onChange: (next: CoverFrame) => void) {
  const box = useRef<HTMLDivElement>(null);
  // Fingers (or the mouse) currently down on the photo.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // The framing as of the last move. Moves can arrive faster than the screen is redrawn, and each
  // has to build on the one before it, not on what was last drawn.
  const latest = useRef(frame);
  useEffect(() => {
    latest.current = frame;
  }, [frame]);
  const change = (next: CoverFrame) => {
    latest.current = next;
    onChange(next);
  };

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    // A touch or the main button only, and never a press on a control inside the box.
    if (e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button, a, input, label')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(e.pointerId);
    const el = box.current;
    if (!before || !el) return;
    // A mouse with no button held has let go, whatever became of its "up".
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      pointers.current.delete(e.pointerId);
      return;
    }
    const now = latest.current;
    const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (other) {
      // Two fingers: the change in the distance between them is the change in zoom.
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (was > 0) change({ ...now, zoom: clamp((now.zoom * is) / was, 1, COVER_ZOOM_MAX) });
      return;
    }
    // One finger: the photo follows it.
    const { width, height } = el.getBoundingClientRect();
    change({
      ...now,
      x: clamp(now.x - (e.clientX - before.x) / (width * now.zoom), 0, 1),
      y: clamp(now.y - (e.clientY - before.y) / (height * now.zoom), 0, 1),
    });
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => pointers.current.delete(e.pointerId);

  return {
    ref: box,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
    onLostPointerCapture: onPointerUp,
    // The hand cursor, and touches move the photo instead of scrolling the page.
    className: 'cursor-grab touch-none select-none active:cursor-grabbing',
  };
}

/** The zoom control that goes with a pad, for anyone who would rather not pinch. */
export function ZoomSlider({
  frame,
  onChange,
}: {
  frame: CoverFrame;
  onChange: (next: CoverFrame) => void;
}) {
  return (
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
  );
}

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
  const pad = useFramePad(frame, onChange);
  return (
    <>
      <div
        {...pad}
        className={cn(
          'bg-muted relative aspect-video w-full overflow-hidden rounded-2xl',
          pad.className,
        )}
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
      <ZoomSlider frame={frame} onChange={onChange} />
    </>
  );
}

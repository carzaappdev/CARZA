'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { cardFieldClass } from '@/components/dealer/ui';
import { Button } from '@/components/ui/button';
import { closeRemovalRequest, findImage, takeDownImage } from '@/lib/actions/moderation';
import { addressOf, targetIn } from '@/lib/takedown';
import { useRun } from '@/lib/use-run';

const NAMES = { post: 'Post', reel: 'Reel', event: 'Event', file: 'Single picture or video' };
/** What an address is of, in a word or two, and where it opens. */
function about(place: string) {
  const target = targetIn(place);
  if (!target) return { name: place, href: place };
  return {
    name:
      target.kind === 'profile' ? `@${target.username}’s picture and banner` : NAMES[target.kind],
    href: addressOf(target),
  };
}

const tick = 'accent-foreground size-4 shrink-0';

/**
 * What an admin does about a request: looks up what the image is on, takes that down (once for each
 * place the person names), then closes the request.
 */
export function RemovalActions({
  requestId,
  address,
  saidMinor,
}: {
  requestId: string;
  address: string;
  /** Whoever asked says that the person shown was under 18. */
  saidMinor: boolean;
}) {
  const { pending, run } = useRun();
  const [looking, startLooking] = useTransition();
  const [where, setWhere] = useState(address);
  /** What would go, once it has been looked up, and what of it the admin leaves up. */
  const [found, setFound] = useState<string[]>([]);
  const [spared, setSpared] = useState<string[]>([]);
  const [minor, setMinor] = useState(saidMinor);
  const [note, setNote] = useState('');
  const busy = pending || looking;
  const going = found.filter((place) => !spared.includes(place));

  const look = () =>
    startLooking(async () => {
      const result = await findImage(where);
      setSpared([]);
      setFound(result.ok ? result.data : []);
      if (!result.ok) toast.error(result.error.message);
    });
  const takeDown = () =>
    run(async () => {
      const result = await takeDownImage({ requestId, addresses: going });
      if (result.ok) setFound([]);
      return result;
    }, 'Down for everyone');
  const close = (takenDown: boolean) =>
    run(() => closeRemovalRequest({ requestId, takenDown, minor, note }), 'Request closed');

  return (
    <>
      <div className="flex flex-col gap-2 border-t pt-3">
        <label className="flex flex-col gap-1.5">
          <span className="font-semibold">Take down</span>
          <input
            value={where}
            onChange={(e) => {
              setWhere(e.target.value);
              setFound([]);
            }}
            maxLength={2000}
            placeholder="Address of the post, reel, event or profile"
            className={cardFieldClass}
          />
        </label>
        <p className="text-muted-foreground">
          For a picture anywhere else, paste the picture’s own address: on a computer, right-click
          it and choose Copy image address.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="self-start rounded-full"
          disabled={!where.trim() || busy}
          onClick={look}
        >
          See what goes
        </Button>
        {found.length ? (
          <fieldset className="mt-1 flex flex-col gap-2">
            <legend className="mb-2 font-semibold">This goes, for everyone</legend>
            {found.map((place, i) => {
              const { name, href } = about(place);
              return (
                <div key={place} className="flex min-h-9 items-center justify-between gap-3">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!spared.includes(place)}
                      onChange={(e) =>
                        setSpared(
                          e.target.checked ? spared.filter((p) => p !== place) : [...spared, place],
                        )
                      }
                      className={tick}
                    />
                    <span>
                      {name}
                      {i ? <span className="text-muted-foreground"> · identical copy</span> : null}
                    </span>
                  </label>
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline underline-offset-4"
                  >
                    Open
                  </a>
                </div>
              );
            })}
            <p className="text-muted-foreground">
              Open each one first, and see who shared it. Untick what isn’t the image. Only exact
              copies are found, so look through that member’s other posts too.
            </p>
            <Button
              variant="destructive"
              size="sm"
              className="self-start rounded-full"
              disabled={!going.length || busy}
              onClick={takeDown}
            >
              Take down
            </Button>
          </fieldset>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 border-t pt-3">
        <label className="flex flex-col gap-1.5">
          <span className="font-semibold">Close the request</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="What you did, for Carza’s records"
            className={cardFieldClass}
          />
        </label>
        {saidMinor ? null : (
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              checked={minor}
              onChange={(e) => setMinor(e.target.checked)}
              className={tick}
            />
            The person shown looks under 18
          </label>
        )}
        <p className="text-muted-foreground">
          Write to them first: we promise to say when it’s done.{' '}
          {minor ? (
            <>
              Report it to the{' '}
              <a href="https://www.cybertipline.org" className="underline underline-offset-4">
                CyberTipline
              </a>{' '}
              too: what you took down is kept privately, for the authorities.
            </>
          ) : (
            'Closing it deletes what you took down for good.'
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="rounded-full" disabled={busy} onClick={() => close(true)}>
            It’s down
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            disabled={busy}
            onClick={() => close(false)}
          >
            Not taken down
          </Button>
        </div>
      </div>
    </>
  );
}

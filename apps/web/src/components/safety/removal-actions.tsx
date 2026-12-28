'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { cardFieldClass } from '@/components/dealer/ui';
import { Button } from '@/components/ui/button';
import { closeRemovalRequest, findImage, takeDownImage } from '@/lib/actions/moderation';
import { addressOf, targetIn } from '@/lib/takedown';
import { useRun } from '@/lib/use-run';

const PAGES = { post: 'Post', reel: 'Reel', event: 'Event' };
/** A file that goes by itself, by where Carza keeps it. */
const FILES: Record<string, string> = {
  avatars: 'Old profile picture or banner',
  'dealership-logos': 'Picture of a business',
  'listing-photos': 'Picture of a car for sale',
  'part-photos': 'Picture of a part for sale',
  'post-photos': 'Picture from a garage, a collection or a deleted post',
  reels: 'Video or cover of a deleted reel',
  'shop-photos': 'Picture of a shop',
  'shop-videos': 'Video of a shop',
};
/** What an address is of, in a few words, and where it opens. */
function about(place: string) {
  const target = targetIn(place);
  if (!target) return { name: place, href: place };
  const { kind } = target;
  return {
    name:
      kind === 'profile'
        ? `@${target.username}’s picture and banner`
        : kind === 'file'
          ? FILES[target.bucket]
          : PAGES[kind],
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
  /** A request about it says that the person shown was under 18. */
  saidMinor: boolean;
}) {
  const { pending, run } = useRun();
  const [looking, startLooking] = useTransition();
  const [where, setWhere] = useState(address);
  /** What would go, once it has been looked up, and what of it the admin leaves up. */
  const [found, setFound] = useState<{ address: string; note: string }[]>([]);
  const [spared, setSpared] = useState<string[]>([]);
  const [looksMinor, setLooksMinor] = useState(false);
  const [note, setNote] = useState('');
  /** It wasn't closed, because the image may still open. */
  const [mayOpen, setMayOpen] = useState(false);
  const busy = pending || looking;
  const minor = saidMinor || looksMinor;
  const going = found.map(({ address: place }) => place).filter((place) => !spared.includes(place));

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
    run(async () => {
      const result = await closeRemovalRequest({ requestId, takenDown, minor, note });
      setMayOpen(!result.ok && result.error.code === 'CONFLICT');
      return result;
    }, 'Request closed');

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
            {found.map(({ address: place, note: more }) => {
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
                      {more ? <span className="text-muted-foreground"> · {more}</span> : null}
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
              Open each one first, and untick what isn’t the image. What was said under a post, a
              reel or an event goes with it. Only exact copies are found, so look through the other
              posts of whoever shared it too.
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
              checked={looksMinor}
              onChange={(e) => setLooksMinor(e.target.checked)}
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
        {mayOpen ? (
          <div className="space-y-2">
            <p>
              The picture or video still opens, itself or as a smaller copy that pages show, or
              Carza can’t be sure yet that it doesn’t.
            </p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                Take down everything the request names, if you haven’t. If only other pictures are
                left there, choose “Not taken down” and say so.
              </li>
              <li>
                Right after you take something down, this is normal: wait two minutes, then try
                again.
              </li>
              <li>
                If it stays like this, delete the copies at Vercel: open the project carza, then CDN
                → Caches → Purge cache, choose Delete and enter * (
                <a
                  href="https://vercel.com/docs/caching/cdn-cache/purge"
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-4"
                >
                  Vercel’s steps
                </a>
                ). Then try again.
              </li>
              <li>
                If that doesn’t help either, leave the request open: it takes a change in Carza’s
                code (docs/ARCHITECTURE.md, 4.6).
              </li>
            </ol>
          </div>
        ) : null}
      </div>
    </>
  );
}

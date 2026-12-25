'use client';

import { useState } from 'react';
import { cardFieldClass } from '@/components/dealer/ui';
import { Button } from '@/components/ui/button';
import { closeRemovalRequest, takeDownImage } from '@/lib/actions/moderation';
import { useRun } from '@/lib/use-run';

/** What an admin does about a request: takes the image down (once for each place), then closes it. */
export function RemovalActions({ requestId, address }: { requestId: string; address: string }) {
  const { pending, run } = useRun();
  const [where, setWhere] = useState(address);
  const [note, setNote] = useState('');
  const close = (takenDown: boolean) =>
    run(() => closeRemovalRequest({ requestId, takenDown, note }), 'Request closed');
  return (
    <>
      <div className="flex flex-col gap-2 border-t pt-3">
        <label className="flex flex-col gap-1.5 font-semibold">
          Take down
          <input
            value={where}
            onChange={(e) => setWhere(e.target.value)}
            maxLength={2000}
            placeholder="Address of the post, reel, event or profile"
            className={cardFieldClass}
          />
        </label>
        <p className="text-muted-foreground">
          A profile loses its picture and banner. For one picture anywhere else, paste the picture’s
          own address: on a computer, right-click it and choose Copy image address.
        </p>
        <Button
          variant="destructive"
          size="sm"
          className="self-start rounded-full"
          disabled={!where.trim() || pending}
          onClick={() => {
            if (window.confirm('Take this down for everyone?'))
              run(
                () => takeDownImage({ requestId, address: where }),
                'Down for everyone, with any identical copies',
              );
          }}
        >
          Take down
        </Button>
      </div>
      <div className="flex flex-col gap-2 border-t pt-3">
        <label className="flex flex-col gap-1.5 font-semibold">
          Close the request
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="What you did, for Carza’s records"
            className={cardFieldClass}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="rounded-full" disabled={pending} onClick={() => close(true)}>
            It’s down
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            disabled={pending}
            onClick={() => close(false)}
          >
            Not taken down
          </Button>
        </div>
      </div>
    </>
  );
}

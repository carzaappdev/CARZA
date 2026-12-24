'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { LIMITS, type ActionResult } from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import {
  cancelTestDrive,
  completeTestDrive,
  messageTestDriveBuyer,
  rescheduleTestDrive,
  respondTestDrive,
} from '@/lib/actions/dealer-leads';
import { cardFieldClass, dealerButton } from './ui';

type Mode = 'confirm' | 'decline' | 'reschedule' | 'cancel' | 'message';

const COPY: Record<Mode, { submit: string; done: string; note: string }> = {
  confirm: {
    submit: 'Confirm test drive',
    done: 'Confirmed. The buyer has been told.',
    note: 'Anything they should know (where to park, who to ask for).',
  },
  decline: {
    submit: 'Decline request',
    done: 'Declined. The buyer has been told.',
    note: 'A word on why, or what else you can offer.',
  },
  reschedule: {
    submit: 'Move test drive',
    done: 'Moved. The buyer has been told the new time.',
    note: 'Why the time changed.',
  },
  cancel: {
    submit: 'Cancel test drive',
    done: 'Cancelled. The buyer has been told.',
    note: 'A word on why.',
  },
  message: {
    submit: 'Send message',
    done: 'Sent.',
    note: 'They answer in your leads.',
  },
};

/**
 * What the dealership can do with one test drive: confirm it at a time (one the buyer offered, or
 * another), decline it, move it, cancel it, mark it done, or write to the buyer. Times are the
 * dealership's local time.
 */
export function TestDriveActions({
  dealershipId,
  requestId,
  buyer,
  can,
  proposed,
  confirmed,
  earliest,
  timeZone,
}: {
  dealershipId: string;
  requestId: string;
  /** Who asked, and their thread about this car if they have one. Null when they are gone. */
  buyer: { name: string; conversationId: string | null } | null;
  can: { respond: boolean; reschedule: boolean; cancel: boolean; complete: boolean };
  /** The buyer's suggested times: [datetime-local value, label]. */
  proposed: (readonly [value: string, label: string])[];
  /** The confirmed time as a datetime-local value, when there is one. */
  confirmed: string;
  earliest: string;
  /** "CST (America/Chicago)". */
  timeZone: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function open(next: Mode) {
    setMode(mode === next ? null : next);
    setError(null);
    setNote('');
    setTime(next === 'confirm' ? (proposed[0]?.[0] ?? '') : next === 'reschedule' ? confirmed : '');
  }

  function run(action: () => Promise<ActionResult<null>>, done: string) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) return setError(result.error.message);
      toast.success(done);
      setMode(null);
      router.refresh();
    });
  }

  const thread = (id: string) => `/dealer/${dealershipId}/leads/${id}` as Route;

  function submit() {
    if (!mode) return;
    setError(null);
    const { done } = COPY[mode];
    if (mode === 'message')
      return startTransition(async () => {
        const result = await messageTestDriveBuyer({ requestId, body: note });
        if (!result.ok) return setError(result.error.message);
        toast.success(done);
        router.push(thread(result.data.conversationId));
      });
    if (mode === 'confirm' || mode === 'decline')
      return run(() => respondTestDrive({ requestId, decision: mode, time, note }), done);
    if (mode === 'reschedule')
      return run(() => rescheduleTestDrive({ requestId, time, note }), done);
    return run(() => cancelTestDrive({ requestId, note }), done);
  }

  if (!can.respond && !can.reschedule && !can.cancel && !can.complete && !buyer) return null;
  const needsTime = mode === 'confirm' || mode === 'reschedule';
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {can.respond ? (
          <>
            <button type="button" className={dealerButton('dark')} onClick={() => open('confirm')}>
              Confirm
            </button>
            <button type="button" className={dealerButton()} onClick={() => open('decline')}>
              Decline
            </button>
          </>
        ) : null}
        {can.complete ? (
          <button
            type="button"
            disabled={pending}
            className={dealerButton('dark')}
            onClick={() => run(() => completeTestDrive({ requestId }), 'Marked as completed.')}
          >
            Mark completed
          </button>
        ) : null}
        {can.reschedule ? (
          <button type="button" className={dealerButton()} onClick={() => open('reschedule')}>
            Change time
          </button>
        ) : null}
        {buyer?.conversationId ? (
          <Link href={thread(buyer.conversationId)} className={dealerButton()}>
            Message
          </Link>
        ) : buyer ? (
          <button type="button" className={dealerButton()} onClick={() => open('message')}>
            Message
          </button>
        ) : null}
        {can.cancel && !can.respond ? (
          <button type="button" className={dealerButton('text')} onClick={() => open('cancel')}>
            Cancel
          </button>
        ) : null}
      </div>
      {mode ? (
        <div className="flex flex-col gap-3 border-t pt-3">
          {mode === 'confirm' && proposed.length ? (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="The buyer’s times">
              {proposed.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={time === value}
                  className={dealerButton(time === value ? 'dark' : 'outline')}
                  onClick={() => setTime(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          {needsTime ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`time-${requestId}`} className="text-sm font-semibold">
                {mode === 'confirm' ? 'Confirmed time' : 'New time'}
              </label>
              <input
                id={`time-${requestId}`}
                type="datetime-local"
                min={earliest}
                step={900}
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className={cardFieldClass}
              />
              <p className="text-muted-foreground text-xs">Your dealership’s time: {timeZone}.</p>
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`note-${requestId}`} className="text-sm font-semibold">
              {mode === 'message' ? `Message to ${buyer?.name}` : 'Note to the buyer (optional)'}
            </label>
            <textarea
              id={`note-${requestId}`}
              rows={2}
              maxLength={mode === 'message' ? LIMITS.messageMaxLength : 1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={COPY[mode].note}
              className={cardFieldClass}
            />
          </div>
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={pending || (needsTime && !time) || (mode === 'message' && !note.trim())}
              className={dealerButton('dark')}
              onClick={submit}
            >
              {pending ? 'Saving…' : COPY[mode].submit}
            </button>
            <button type="button" className={dealerButton('text')} onClick={() => setMode(null)}>
              Back
            </button>
          </div>
        </div>
      ) : error ? (
        <FormMessage tone="error">{error}</FormMessage>
      ) : null}
    </div>
  );
}

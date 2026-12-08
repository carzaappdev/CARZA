'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CalendarClockIcon, HandCoinsIcon, MessageSquareIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { messageDealer, requestTestDrive } from '@/lib/actions/dealer-leads';
import { makeOffer } from '@/lib/actions/dealer-offers';

const field =
  'border-input placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-xl border bg-transparent px-3.5 py-2.5 text-base outline-none focus-visible:ring-4';

type Props = {
  listingId: string;
  dealerName: string;
  /** Signed-out visitors are sent to sign in, and brought back to this car. */
  signedIn: boolean;
};

const signInHref = (listingId: string) =>
  `/sign-in?next=${encodeURIComponent(`/listings/${listingId}`)}` as Route;

/** "Message dealer": the buyer's first message about this car. It opens their thread with the dealer. */
export function MessageDealer({ listingId, dealerName, signedIn }: Props) {
  const router = useRouter();
  const [body, setBody] = useState('Hi, is this car still available?');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!signedIn)
    return (
      <Button asChild variant="outline" size="lg">
        <Link href={signInHref(listingId)}>
          <MessageSquareIcon /> Message dealer
        </Link>
      </Button>
    );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="lg">
          <MessageSquareIcon /> Message dealer
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Message {dealerName}</DialogTitle>
        <DialogDescription>
          The dealership’s team replies in your Carza messages. Your phone number and email stay
          private unless you share them.
        </DialogDescription>
        <label htmlFor="dealer-message" className="sr-only">
          Your message
        </label>
        <textarea
          id="dealer-message"
          rows={4}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className={field}
        />
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <Button
          size="lg"
          disabled={pending || !body.trim()}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await messageDealer({ listingId, body });
              if (!result.ok) return setError(result.error.message);
              router.push(`/messages/${result.data.conversationId}` as Route);
            })
          }
        >
          {pending ? 'Sending…' : 'Send message'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Request a test drive": up to three times that suit the buyer, typed in the dealership's own time
 * zone (named on the form), which is how the dealer then confirms one.
 */
export function RequestTestDrive({
  listingId,
  dealerName,
  signedIn,
  timeZone,
  earliest,
}: Props & {
  /** The dealership's zone, as people say it: "CST (America/Chicago)". */
  timeZone: string;
  /** The earliest time that can be asked for, as a datetime-local value in that zone. */
  earliest: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [times, setTimes] = useState(['', '', '']);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const chosen = times.filter(Boolean);

  if (!signedIn)
    return (
      <Button asChild variant="outline" size="lg">
        <Link href={signInHref(listingId)}>
          <CalendarClockIcon /> Request a test drive
        </Link>
      </Button>
    );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="lg">
          <CalendarClockIcon /> Request a test drive
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Request a test drive</DialogTitle>
        <DialogDescription>
          Suggest up to three times. {dealerName} confirms one or offers another. Times are in the
          dealership’s time zone: {timeZone}.
        </DialogDescription>
        {times.map((value, index) => (
          <div key={index} className="flex flex-col gap-1.5">
            <label htmlFor={`drive-time-${index}`} className="text-sm font-semibold">
              {['First choice', 'Second choice', 'Third choice'][index]}
              {index === 0 ? '' : ' (optional)'}
            </label>
            <input
              id={`drive-time-${index}`}
              type="datetime-local"
              min={earliest}
              step={900}
              value={value}
              onChange={(e) =>
                setTimes((current) => current.map((t, i) => (i === index ? e.target.value : t)))
              }
              className={field}
            />
          </div>
        ))}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="drive-note" className="text-sm font-semibold">
            Note (optional)
          </label>
          <textarea
            id="drive-note"
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything the dealer should know."
            className={field}
          />
        </div>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <Button
          size="lg"
          disabled={pending || chosen.length === 0}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await requestTestDrive({ listingId, times: chosen, note });
              if (!result.ok) return setError(result.error.message);
              setOpen(false);
              setTimes(['', '', '']);
              setNote('');
              toast.success('Request sent. The dealer will confirm a time.', {
                action: {
                  label: 'View',
                  onClick: () => router.push('/account/test-drives'),
                },
              });
            })
          }
        >
          {pending ? 'Sending…' : 'Send request'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Make an offer": an amount in dollars and an optional note. The dealer accepts, counters or
 * declines; an accepted offer agrees a price and is not a purchase. A buyer who already has an offer
 * in play on this car is shown where it stands instead.
 */
export function MakeOffer({
  listingId,
  dealerName,
  signedIn,
  asking,
  current,
}: Props & {
  /** The asking price, formatted: "$219,900". */
  asking: string;
  /** The buyer's offer in play on this car: what it is and where it stands. */
  current: { amount: string; standing: string } | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!signedIn)
    return (
      <Button asChild variant="outline" size="lg">
        <Link href={signInHref(listingId)}>
          <HandCoinsIcon /> Make an offer
        </Link>
      </Button>
    );
  if (current)
    return (
      <Link
        href="/account/offers"
        className="hover:border-foreground/30 focus-visible:ring-ring/50 rounded-2xl border px-4 py-3 text-sm outline-none focus-visible:ring-[3px]"
      >
        <span className="flex items-center gap-2 font-semibold">
          <HandCoinsIcon className="size-4" aria-hidden /> Your offer: {current.amount}
        </span>
        <span className="text-muted-foreground mt-0.5 block">{current.standing}</span>
      </Link>
    );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="lg">
          <HandCoinsIcon /> Make an offer
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Make an offer</DialogTitle>
        <DialogDescription>
          {dealerName} can accept, counter or decline. An accepted offer agrees a price; it isn’t a
          purchase until you complete the sale with the dealer. Asking price: {asking}.
        </DialogDescription>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="offer-amount" className="text-sm font-semibold">
            Your offer (USD)
          </label>
          <input
            id="offer-amount"
            inputMode="numeric"
            autoComplete="off"
            placeholder={asking}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={field}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="offer-message" className="text-sm font-semibold">
            Note (optional)
          </label>
          <textarea
            id="offer-message"
            rows={2}
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Anything that helps: financing arranged, a trade-in, when you can collect."
            className={field}
          />
        </div>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <Button
          size="lg"
          disabled={pending || !amount.trim()}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await makeOffer({ listingId, amount, message });
              if (!result.ok) return setError(result.error.message);
              setOpen(false);
              setAmount('');
              setMessage('');
              toast.success('Offer sent. You’ll be told when the dealer answers.', {
                action: { label: 'View', onClick: () => router.push('/account/offers') },
              });
              router.refresh();
            })
          }
        >
          {pending ? 'Sending…' : 'Send offer'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

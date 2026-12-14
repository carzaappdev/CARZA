'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { MessageSquareIcon } from 'lucide-react';
import { LIMITS } from '@carza/shared';
import { buyerFieldClass } from '@/components/dealer/ui';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { sendMessage, startConversation } from '@/lib/actions/messages';

/**
 * "Message seller", on a member's own car: the buyer's first message, sent as an ordinary Carza
 * message between the two of them. It names the car, since a seller may have several. Signed-out
 * visitors are sent to sign in, and brought back to this car.
 */
export function MessageSeller({
  listingId,
  sellerId,
  sellerName,
  car,
  signedIn,
}: {
  listingId: string;
  sellerId: string;
  sellerName: string;
  /** "2019 BMW M3 Competition". */
  car: string;
  signedIn: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState(`Hi, is your ${car} still available?`);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!signedIn)
    return (
      <Button asChild variant="outline" size="lg">
        <Link href={`/sign-in?next=${encodeURIComponent(`/listings/${listingId}`)}` as Route}>
          <MessageSquareIcon /> Message seller
        </Link>
      </Button>
    );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="lg">
          <MessageSquareIcon /> Message seller
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Message {sellerName}</DialogTitle>
        <DialogDescription>
          They reply in your Carza messages. Your phone number and email stay private unless you
          share them.
        </DialogDescription>
        <label htmlFor="seller-message" className="sr-only">
          Your message
        </label>
        <textarea
          id="seller-message"
          rows={4}
          maxLength={LIMITS.messageMaxLength}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className={buyerFieldClass}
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
              const thread = await startConversation({ userId: sellerId });
              if (!thread.ok) return setError(thread.error.message);
              const { conversationId } = thread.data;
              const sent = await sendMessage({ conversationId, body });
              if (!sent.ok) return setError(sent.error.message);
              router.push(`/messages/${conversationId}` as Route);
            })
          }
        >
          {pending ? 'Sending…' : 'Send message'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

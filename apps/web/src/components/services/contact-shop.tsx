'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { MessageSquareIcon } from 'lucide-react';
import { buyerFieldClass } from '@/components/dealer/ui';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { messageServiceShop } from '@/lib/actions/shop';

/**
 * "Message shop": a member's message to a service shop. It opens their thread with the shop (or adds
 * to the one they have); the shop's team answers in Carza messages. Signed-out visitors are sent to
 * sign in, and brought back to this shop.
 */
export function MessageShop({
  dealershipId,
  shopName,
  slug,
  signedIn,
}: {
  dealershipId: string;
  shopName: string;
  slug: string;
  signedIn: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!signedIn)
    return (
      <Button asChild size="lg">
        <Link href={`/sign-in?next=${encodeURIComponent(`/parts/services/shop/${slug}`)}` as Route}>
          <MessageSquareIcon /> Message shop
        </Link>
      </Button>
    );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="lg">
          <MessageSquareIcon /> Message shop
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Message {shopName}</DialogTitle>
        <DialogDescription>
          The shop’s team replies in your Carza messages. Your phone number and email stay private
          unless you share them.
        </DialogDescription>
        <label htmlFor="shop-message" className="sr-only">
          Your message
        </label>
        <textarea
          id="shop-message"
          rows={4}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="What do you need done, and on which car?"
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
              const result = await messageServiceShop({ dealershipId, body });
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

'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/**
 * What a visitor without an account sees when they reach for something that needs one (Mahdy,
 * 2026-12-14 and 2026-12-17): one of the members' own sections, or liking, commenting on or sharing a
 * post. It says so, with Join Carza and, for someone who already has an account, Sign In. Signing in
 * comes back to `next`; someone new goes through first-run setup, as joining always does.
 */
export function AccountPrompt({
  what,
  next,
  open,
  onOpenChange,
}: {
  /** What they reached for: "open My Garage", "like posts". Kept while the prompt closes, so its words
   * don't change on the way out. */
  what: string | null;
  /** Where signing in comes back to. */
  next: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const query = next && next !== '/' ? `?next=${encodeURIComponent(next)}` : '';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>You need a Carza account</DialogTitle>
        <DialogDescription>Join Carza to {what}.</DialogDescription>
        <Button asChild size="lg">
          <Link href={`/sign-up${query}` as Route}>Join Carza</Link>
        </Button>
        <p className="text-muted-foreground text-center text-sm">
          Already part of Carza?{' '}
          <Link
            href={`/sign-in${query}` as Route}
            className="text-foreground font-semibold underline-offset-4 hover:underline"
          >
            Sign In
          </Link>
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** An AccountPrompt with what to say kept between asks: `ask("like posts")` opens it. */
export function useAccountPrompt(next: string | null) {
  const [what, setWhat] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const ask = (thing: string) => {
    setWhat(thing);
    setOpen(true);
  };
  const prompt = <AccountPrompt what={what} next={next} open={open} onOpenChange={setOpen} />;
  return [prompt, ask] as const;
}

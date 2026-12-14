'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { NavItem } from './nav';

/**
 * What a visitor without an account sees when they tap one of the members' own sections (Mahdy,
 * 2026-12-14): that it needs a Carza account, with Join Carza and, for someone who already has one,
 * Sign In. Signing in lands on the section they tapped; someone new goes through first-run setup,
 * as joining always does, and lands on the feed.
 */
export function AccountPrompt({
  section,
  open,
  onOpenChange,
}: {
  /** The section that was tapped. Kept while the prompt closes, so its words don't change on the way out. */
  section: NavItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const next = section && section.href !== '/' ? `?next=${encodeURIComponent(section.href)}` : '';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>You need a Carza account</DialogTitle>
        <DialogDescription>Join Carza to open {section?.label}.</DialogDescription>
        <Button asChild size="lg">
          <Link href={`/sign-up${next}` as Route}>Join Carza</Link>
        </Button>
        <p className="text-muted-foreground text-center text-sm">
          Already part of Carza?{' '}
          <Link
            href={`/sign-in${next}` as Route}
            className="text-foreground font-semibold underline-offset-4 hover:underline"
          >
            Sign In
          </Link>
        </p>
      </DialogContent>
    </Dialog>
  );
}

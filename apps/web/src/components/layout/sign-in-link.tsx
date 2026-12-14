'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';

/**
 * The header's Sign in, for a visitor. It carries the page they are on, so signing in brings them back
 * to it. (The sign-in page checks `next` before following it.)
 */
export function SignInLink() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = search ? `${pathname}?${search}` : pathname;
  const href = here === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(here)}`;
  return (
    <Button asChild size="sm" className="rounded-full">
      <Link href={href as Route}>Sign in</Link>
    </Button>
  );
}

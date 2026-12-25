import type { ReactNode } from 'react';
import Link from 'next/link';
import { AuthHeader } from '@/components/auth/auth-header';
import { LEGAL_LINKS } from '@/components/legal/legal';

/** Account screens (sign in, join, password reset, first-run setup): the whole screen on a phone, one card on anything wider. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    // One column exactly as wide as the screen: without it a long unbroken line inside (a file name, an
    // email address) could push the whole card wider than a phone.
    <main className="grid min-h-dvh grid-cols-[minmax(0,1fr)] place-items-center bg-white sm:bg-neutral-100 sm:px-3 sm:py-6 dark:bg-black sm:dark:bg-neutral-950">
      <div className="flex w-full max-w-[440px] flex-col gap-4 max-sm:min-h-dvh max-sm:pb-6">
        <div className="bg-white px-5 pt-6 pb-8 text-black max-sm:flex-1 sm:rounded-[2rem] sm:border sm:px-8 dark:bg-black dark:text-white">
          <AuthHeader />
          {children}
        </div>
        <nav
          aria-label="Policies"
          className="text-muted-foreground flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs"
        >
          {LEGAL_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="hover:text-foreground">
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}

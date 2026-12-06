import type { ReactNode } from 'react';
import Link from 'next/link';
import { AuthHeader } from '@/components/auth/auth-header';
import { LEGAL_LINKS } from '@/components/legal/legal';

/** Account screens (sign in, join, password reset, first-run setup): one card on a plain backdrop. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-neutral-100 px-3 py-6 dark:bg-neutral-950">
      <div className="flex w-full max-w-[440px] flex-col gap-4">
        <div className="rounded-[2rem] border bg-white px-5 pt-6 pb-8 text-black sm:px-8 dark:bg-black dark:text-white">
          <AuthHeader />
          {children}
        </div>
        <nav
          aria-label="Policies"
          className="text-muted-foreground flex justify-center gap-4 text-xs"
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

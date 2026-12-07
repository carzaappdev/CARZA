'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CarzaLogo } from '@/components/brand/logo';
import { Wordmark } from '@/components/brand/wordmark';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { isActive, TAB_BAR } from './nav';

/**
 * Top-left of the header. The launch app shows the logo. The full experience shows the CARZA wordmark
 * on Community (and anywhere outside the five sections) and the section's name everywhere else.
 */
export function HeaderBrand({ compact }: { compact: boolean }) {
  const pathname = usePathname();
  if (!FULL_EXPERIENCE) return <CarzaLogo size="sm" compact={compact} />;
  const section = TAB_BAR.find((item) => isActive(item, pathname, TAB_BAR));
  if (section && section.href !== '/') {
    return (
      <Link
        href={section.href}
        className="font-display text-lg leading-none font-bold tracking-tight text-balance"
      >
        {section.label}
      </Link>
    );
  }
  return (
    <Link href="/" aria-label="Carza home" className="inline-flex">
      <Wordmark className="text-[1.35rem]" />
    </Link>
  );
}

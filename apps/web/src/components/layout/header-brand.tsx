'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CarzaLogo } from '@/components/brand/logo';
import { Wordmark } from '@/components/brand/wordmark';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { sectionTitle, tabBar } from './nav';

/**
 * Top-left of the header. The launch app shows the logo. The full experience shows the CARZA logo
 * on Community (and anywhere outside the tabs' sections) and the section's name everywhere else.
 */
export function HeaderBrand({
  compact,
  creator,
  username,
}: {
  compact: boolean;
  creator: boolean;
  username: string | null;
}) {
  const pathname = usePathname();
  if (!FULL_EXPERIENCE) return <CarzaLogo size="sm" compact={compact} />;
  const section = sectionTitle(pathname, tabBar(creator, username));
  if (section) {
    return (
      <Link
        href={section.href}
        className="font-display text-lg leading-none font-bold tracking-tight text-balance max-[359px]:text-base"
      >
        {section.label}
      </Link>
    );
  }
  return (
    <Link href="/" aria-label="Carza home" className="inline-flex">
      <Wordmark className="h-[1.125rem] max-[359px]:h-4" sizes="110px" />
    </Link>
  );
}

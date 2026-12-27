'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CarzaLogo } from '@/components/brand/logo';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { sectionTitle, tabBar } from './nav';

/**
 * Top-left of the header. The launch app shows the logo. The full experience shows the CARZA logo
 * on Community (and anywhere outside the tabs' sections) and the section's name everywhere else.
 */
export function HeaderBrand({ username }: { username: string | null }) {
  const pathname = usePathname();
  const section = FULL_EXPERIENCE ? sectionTitle(pathname, tabBar(username)) : null;
  if (!section) return <CarzaLogo />;
  return (
    <Link
      href={section.href}
      className="font-display text-lg leading-none font-bold tracking-tight text-balance max-[359px]:text-base"
    >
      {section.label}
    </Link>
  );
}

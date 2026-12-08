'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CarzaLogo } from '@/components/brand/logo';
import { Wordmark } from '@/components/brand/wordmark';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { isActive, tabBar } from './nav';

/**
 * Top-left of the header. The launch app shows the logo. The full experience shows the CARZA wordmark
 * on Community (and anywhere outside the five sections) and the section's name everywhere else.
 */
export function HeaderBrand({ compact, creator }: { compact: boolean; creator: boolean }) {
  const pathname = usePathname();
  if (!FULL_EXPERIENCE) return <CarzaLogo size="sm" compact={compact} />;
  const tabs = tabBar(creator);
  const section = tabs.find((item) => isActive(item, pathname, tabs));
  if (section && section.href !== '/') {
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
      <Wordmark className="text-[1.35rem] max-[359px]:text-[1.2rem]" />
    </Link>
  );
}

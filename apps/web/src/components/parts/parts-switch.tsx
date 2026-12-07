import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Parts | Services, under the section title. */
export function PartsSwitch({ active }: { active: 'parts' | 'services' }) {
  const tab = (on: boolean) =>
    cn(
      'focus-visible:ring-ring/50 flex h-10 items-center justify-center rounded-full text-[15px] font-semibold outline-none focus-visible:ring-[3px]',
      on ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
    );
  return (
    <nav
      aria-label="Parts and services"
      className="bg-muted grid grid-cols-2 gap-1 rounded-full p-1"
    >
      <Link
        href="/parts"
        aria-current={active === 'parts' ? 'page' : undefined}
        className={tab(active === 'parts')}
      >
        Parts
      </Link>
      <Link
        href="/parts/services"
        aria-current={active === 'services' ? 'page' : undefined}
        className={tab(active === 'services')}
      >
        Services
      </Link>
    </nav>
  );
}

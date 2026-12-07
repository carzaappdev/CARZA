import type { Route } from 'next';
import Link from 'next/link';
import { ArrowUpRightIcon, type LucideIcon } from 'lucide-react';

/** One tile in a two-column discovery grid: icon, title, a short line, and an arrow. */
export function CategoryTile({
  href,
  Icon,
  title,
  subtitle,
}: {
  href: Route;
  Icon: LucideIcon;
  title: string;
  subtitle: string;
}) {
  return (
    <Link
      href={href}
      className="bg-card hover:border-foreground/30 focus-visible:ring-ring/50 flex h-full min-h-[132px] flex-col rounded-3xl border p-4 outline-none focus-visible:ring-[3px]"
    >
      <span className="flex items-start justify-between">
        <span className="bg-muted grid size-10 place-items-center rounded-2xl">
          <Icon className="size-5" aria-hidden />
        </span>
        <ArrowUpRightIcon className="text-muted-foreground size-4" aria-hidden />
      </span>
      <span className="mt-auto pt-4 leading-tight font-semibold">{title}</span>
      <span className="text-muted-foreground mt-1 text-xs leading-snug">{subtitle}</span>
    </Link>
  );
}

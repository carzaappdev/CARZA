import type { Route } from 'next';
import Link from 'next/link';

export type ProfileStat = { value: string; label: string; href: Route };

/** Followers, following, and what the profile holds (collections or vehicles), side by side. */
export function ProfileStats({ stats }: { stats: ProfileStat[] }) {
  return (
    <ul className="mt-5 grid grid-cols-3 divide-x border-y py-3.5">
      {stats.map((stat) => (
        <li key={stat.label}>
          <Link
            href={stat.href}
            className="focus-visible:ring-ring/50 flex flex-col items-center gap-0.5 rounded-md outline-none focus-visible:ring-[3px]"
          >
            <span className="text-[17px] leading-tight font-bold tracking-tight tabular-nums">
              {stat.value}
            </span>
            <span className="text-muted-foreground text-xs">{stat.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

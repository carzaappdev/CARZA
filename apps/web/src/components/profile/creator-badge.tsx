import { BadgeCheckIcon } from 'lucide-react';

/** The line above an approved Creator's name. Only Carza admins can grant it. */
export function CreatorBadge() {
  return (
    <p className="text-muted-foreground flex items-center gap-1.5 text-[10px] font-bold tracking-[0.09em]">
      <BadgeCheckIcon className="text-foreground size-3.5" aria-hidden />
      CARZA CREATOR
    </p>
  );
}

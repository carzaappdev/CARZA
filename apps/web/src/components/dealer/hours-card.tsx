import { ClockIcon } from 'lucide-react';
import { openStatus, openingHoursRows, timeZoneAbbr, type OpeningHours } from '@carza/shared';
import { cn } from '@/lib/utils';

/**
 * A business's opening hours on its public page: whether it is open right now by its own clock, then
 * the week, with today marked. `whose` names the clock: "Dealership’s", "Shop’s".
 */
export function HoursCard({
  hours,
  timeZone,
  whose,
}: {
  hours: OpeningHours;
  timeZone: string;
  whose: string;
}) {
  const status = openStatus(hours, timeZone);
  return (
    <section
      aria-labelledby="hours"
      className="flex max-w-sm flex-col gap-2 rounded-2xl border p-4"
    >
      <h2 id="hours" className="flex items-center gap-2 text-sm font-semibold">
        <ClockIcon className="text-muted-foreground size-4" aria-hidden />
        <span className={cn(status.open && 'text-emerald-700 dark:text-emerald-400')}>
          {status.text}
        </span>
      </h2>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {openingHoursRows(hours).map((row) => (
          <div
            key={row.day}
            className={cn('contents', row.day === status.today && 'font-semibold')}
          >
            <dt>{row.label}</dt>
            <dd className="text-right tabular-nums">{row.text}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground text-xs">
        {whose} local time ({timeZoneAbbr(timeZone)}).
      </p>
    </section>
  );
}

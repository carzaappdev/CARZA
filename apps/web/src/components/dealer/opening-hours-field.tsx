'use client';

import {
  OPENING_DAYS,
  OPENING_DAY_LABELS,
  type OpeningDay,
  type OpeningHours,
} from '@carza/shared';

const time =
  'border-input focus-visible:border-foreground focus-visible:ring-foreground/10 bg-background h-11 min-w-0 rounded-xl border px-2 text-base outline-none focus-visible:ring-4 disabled:opacity-40';

/** A week of opening hours with no day open at all, as the forms send it: no hours to show. */
export const hoursOrNone = (hours: OpeningHours) =>
  OPENING_DAYS.some((day) => hours[day]) ? hours : null;

/**
 * A week of opening hours to edit: tick the days the business is open and set when. The times are on
 * the business's own clock, which `timeZone` names ("CST (America/Chicago)").
 */
export function OpeningHoursField({
  hours,
  onChange,
  timeZone,
  whose,
  error,
}: {
  hours: OpeningHours;
  onChange: (hours: OpeningHours) => void;
  timeZone: string;
  /** "Your dealership’s", "Your shop’s". */
  whose: string;
  error?: string;
}) {
  const setDay = (day: OpeningDay, value: OpeningHours[OpeningDay]) =>
    onChange({ ...hours, [day]: value });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1.5 text-sm font-bold">Opening hours</legend>
      <p className="text-muted-foreground text-xs">
        {whose} local time: {timeZone}. Untick a day you’re closed.
      </p>
      <ul className="flex flex-col gap-2">
        {OPENING_DAYS.map((day) => {
          const span = hours[day];
          const label = OPENING_DAY_LABELS[day];
          return (
            <li
              key={day}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 sm:grid-cols-[150px_minmax(0,1fr)]"
            >
              <label className="flex items-center gap-2.5 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="accent-foreground size-[18px]"
                  checked={span !== null}
                  onChange={(e) =>
                    setDay(day, e.target.checked ? { open: '09:00', close: '18:00' } : null)
                  }
                />
                {label}
              </label>
              {span ? (
                <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                  <input
                    type="time"
                    aria-label={`${label} opens`}
                    value={span.open}
                    onChange={(e) => setDay(day, { ...span, open: e.target.value })}
                    className={time}
                  />
                  <span className="text-muted-foreground text-sm">to</span>
                  <input
                    type="time"
                    aria-label={`${label} closes`}
                    value={span.close}
                    onChange={(e) => setDay(day, { ...span, close: e.target.value })}
                    className={time}
                  />
                </div>
              ) : (
                <span className="text-muted-foreground text-sm">Closed</span>
              )}
            </li>
          );
        })}
      </ul>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

import type { ReactNode } from 'react';

/** A section's title and one-line summary, with an optional action on the right. */
export function SectionRow({
  title,
  summary,
  action,
}: {
  title: string;
  summary: string;
  action?: ReactNode;
}) {
  return (
    <div className="mt-5 mb-3 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-lg leading-tight font-bold tracking-tight">{title}</h2>
        <p className="text-muted-foreground mt-0.5 text-xs">{summary}</p>
      </div>
      {action}
    </div>
  );
}

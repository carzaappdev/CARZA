import type { ReactNode } from 'react';

/** The About tab: the bio again, then a few facts about the account, one per line. */
export function ProfileAbout({
  firstName,
  bio,
  facts,
  children,
}: {
  firstName: string;
  bio: ReactNode;
  facts: { label: string; value: string }[];
  children?: ReactNode;
}) {
  return (
    <section className="px-0.5 py-4">
      <h2 className="text-sm font-semibold">About {firstName}</h2>
      {bio ? <div className="text-muted-foreground mt-1.5 text-sm break-words">{bio}</div> : null}
      <dl className="mt-4">
        {facts.map((fact) => (
          <div key={fact.label} className="flex items-center justify-between gap-4 border-t py-3.5">
            <dt className="text-muted-foreground text-xs">{fact.label}</dt>
            <dd className="text-right text-xs font-semibold">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

import type { LucideIcon } from 'lucide-react';
import { signOut } from '@/app/auth/actions';
import { SignOutForm } from '@/components/auth/sign-out-form';
import { AccessKicker } from './access';

/**
 * The top of an application's status page (a dealership's or a shop's): where it stands with Carza, in
 * words and as numbered steps.
 */
export function ApplicationStatus({
  Icon,
  kicker,
  title,
  body,
  steps,
}: {
  Icon: LucideIcon;
  kicker: string;
  title: string;
  body: string;
  /** Each step and where it stands: ["Application received", "Dec 10, 2026"]. */
  steps: [string, string][];
}) {
  return (
    <section className="flex flex-col items-center gap-4 rounded-2xl border p-6 text-center">
      <span className="bg-muted grid size-16 place-items-center rounded-full border">
        <Icon className="size-7" aria-hidden />
      </span>
      <AccessKicker>{kicker}</AccessKicker>
      <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">{title}</h1>
      <p className="text-muted-foreground text-[15px] leading-relaxed">{body}</p>
      <ol className="w-full divide-y text-left text-sm">
        {steps.map(([label, state], i) => (
          <li key={label} className="flex flex-wrap gap-x-1.5 py-3">
            <b>
              {i + 1}. {label}
            </b>
            <span className="text-muted-foreground">· {state}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What was sent to Carza, as label and value rows. A row with nothing to say is left out. */
export function ApplicationFacts({ facts }: { facts: [string, string | null | undefined][] }) {
  return (
    <dl className="divide-y text-sm">
      {facts.map(([label, value]) =>
        value ? (
          <div key={label} className="flex justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground shrink-0">{label}</dt>
            <dd className="min-w-0 text-right font-medium break-words">{value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

export function SignOutLink() {
  return (
    <SignOutForm action={signOut}>
      <button
        type="submit"
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 w-full rounded-full py-2 text-sm font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
      >
        Sign out
      </button>
    </SignOutForm>
  );
}

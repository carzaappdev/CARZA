import { useMemo, useSyncExternalStore } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { MailCheckIcon } from 'lucide-react';
import { createClient } from '@/lib/supabase/browser';

// What a business's Create Account form shares, whichever kind of business it is (dealership or shop).

type Draft = (input: Record<string, unknown>) => Record<string, string>;
const neverChanges = () => () => {};

function storedText(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * What someone typed on a Create Account form, kept in this tab only and never with the passwords
 * (`draft` keeps the application's fields alone). If their email already has a Carza account no new one
 * is made, so they log in instead and find the application filled in rather than lost. `kept`: the
 * answers as form values, only when `enabled`, or null if there are none or they can't be read.
 */
export function useKeptAnswers(key: string, draft: Draft, enabled: boolean) {
  const text = useSyncExternalStore(
    neverChanges,
    () => (enabled ? storedText(key) : null),
    () => null,
  );
  const kept = useMemo(() => {
    if (!text) return null;
    try {
      const answers = draft(JSON.parse(text) as Record<string, unknown>);
      return Object.keys(answers).length ? answers : null;
    } catch {
      return null;
    }
  }, [text, draft]);

  return {
    kept,
    keep(values: Record<string, unknown>) {
      try {
        sessionStorage.setItem(key, JSON.stringify(draft(values)));
      } catch {
        // Private browsing or a full store: they retype, nothing else is lost.
      }
    },
    forget() {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // Nothing was kept.
      }
    },
  };
}

/**
 * A ZIP code of five digits that isn't one, as the form's own error, or null. Asked before anything is
 * sent: a new account's application only reaches the server once its email is confirmed, which is late to
 * hear about a typo. If the question can't be answered the form goes on, and the server checks it.
 */
export async function unknownZip(postalCode: string) {
  const { data, error } = await createClient()
    .from('postal_codes')
    .select('code')
    .eq('code', postalCode.trim())
    .maybeSingle();
  return error || data ? null : { postalCode: 'We don’t recognise that ZIP code.' };
}

/**
 * After creating the login where email confirmation is on: nothing is sent to Carza until they confirm.
 * The same words whether or not the address already has an account, and true in both cases: an
 * address that has one gets no email, so the screen never says one was sent. `afterwards`: what they
 * can do once it is confirmed, if anything.
 */
export function ConfirmEmail({
  email,
  login,
  afterwards,
}: {
  email: string;
  login: Route;
  afterwards?: string;
}) {
  return (
    <div
      className="flex flex-col items-center gap-4 rounded-2xl border p-6 text-center"
      role="status"
    >
      <span className="bg-success/10 text-success grid size-14 place-items-center rounded-full">
        <MailCheckIcon className="size-7" aria-hidden />
      </span>
      <h2 className="font-display text-xl font-bold tracking-tight">Confirm your business email</h2>
      <p className="text-muted-foreground text-[15px]">
        If <span className="text-foreground font-medium break-all">{email}</span> is new to CARZA, a
        confirmation link is on its way. Open it to confirm the address. Your application goes to
        CARZA as soon as you do{afterwards ? `, ${afterwards}` : ''}.
      </p>
      <p className="text-muted-foreground text-sm">
        Nothing yet? Check spam. If this email already has a CARZA account, no email is sent:{' '}
        <Link href={login} className="text-foreground font-semibold underline underline-offset-4">
          Log in
        </Link>{' '}
        with that account and your answers will be waiting.
      </p>
    </div>
  );
}

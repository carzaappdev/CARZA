'use client';

import { Fragment, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from '@/app/auth/actions';
import { SignOutForm } from '@/components/auth/sign-out-form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { agreeToTerms } from '@/lib/actions/legal';
import { useRun } from '@/lib/use-run';
import { LEGAL_IN_FORCE, LEGAL_VERSION } from './legal';

const KEY = 'carza:terms-later';
const listeners = new Set<() => void>();
const link = 'text-foreground font-semibold underline underline-offset-4';

const TEXTS = [
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy Policy'],
  ['/guidelines', 'Community Guidelines'],
] as const;
/** Never covered: the texts, and Settings, where someone who doesn't agree can leave with their data. */
const OPEN: string[] = [...TEXTS.map(([href]) => href), '/account/settings'];

/** Until the new texts count for them a member can put it off, on this device; after that they can't. */
function read() {
  if (Date.now() >= LEGAL_IN_FORCE) return 'must';
  try {
    return localStorage.getItem(KEY) === LEGAL_VERSION ? null : 'may';
  } catch {
    return null; // Storage blocked: "Not now" couldn't be kept, so don't ask on every page.
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function putOff() {
  try {
    localStorage.setItem(KEY, LEGAL_VERSION);
  } catch {
    // It asks again on the next page.
  }
  listeners.forEach((cb) => cb());
}

/** Asks a member who hasn't agreed to the current version of our Terms to: one tap, and it's recorded. */
export function AgreeToTerms() {
  const ask = useSyncExternalStore(subscribe, read, () => null);
  const pathname = usePathname();
  const { pending, run } = useRun();
  if (!ask || OPEN.includes(pathname)) return null;
  const from = new Date(LEGAL_IN_FORCE).toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  return (
    <Dialog open onOpenChange={() => ask === 'may' && putOff()}>
      <DialogContent
        closable={ask === 'may'}
        // Not on "I agree": a key pressed as this opens must not agree to anything.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        className="outline-none"
      >
        <DialogTitle>We’ve updated our Terms</DialogTitle>
        <DialogDescription className="text-[15px] leading-relaxed">
          Our new{' '}
          {TEXTS.map(([href, label], i) => (
            <Fragment key={href}>
              {['', ', ', ' and '][i]}
              <Link href={href} className={link}>
                {label}
              </Link>
            </Fragment>
          ))}{' '}
          cover everything Carza does today: cars for sale, services, parts, messages and more.{' '}
          {ask === 'may'
            ? `They apply to you from ${from}.`
            : 'They apply now, so agree to them to keep using Carza.'}
        </DialogDescription>
        <Button
          size="lg"
          className="rounded-full"
          disabled={pending}
          onClick={() => run(() => agreeToTerms(LEGAL_VERSION), 'Thanks, that’s noted')}
        >
          I agree
        </Button>
        {ask === 'may' ? (
          <Button size="lg" variant="ghost" className="rounded-full" onClick={putOff}>
            Not now
          </Button>
        ) : (
          <div className="text-muted-foreground flex flex-wrap justify-center gap-x-1.5 text-sm">
            <p>
              Don’t agree? Download your data or delete your account in{' '}
              <Link href="/account/settings" className={link}>
                Settings
              </Link>
              , or
            </p>
            <SignOutForm action={signOut}>
              <button type="submit" className={link}>
                sign out
              </button>
            </SignOutForm>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { emailSchema } from '@carza/shared';
import { handOffEmail } from '@/lib/email-handoff';
import { BUSINESS_DOORS, OPEN_DOORS, type BusinessDoor } from '@/lib/business-doors';
import s from './welcome.module.css';

/**
 * Business login, in the welcome screen's sheet (the owner's approved design, 2026-12-20): Dealer,
 * Service or Parts (Dealer first) and a work email. Continue opens that kind's own login page with the
 * email already in it; the password and every check of who may do what stay there, so the kind chosen
 * here only decides which page opens. Switching kinds keeps what was typed. Closing the sheet starts
 * the form over.
 */
export function BusinessLoginForm({
  pending,
  onPending,
}: {
  pending: boolean;
  onPending: (pending: boolean) => void;
}) {
  const router = useRouter();
  const errorId = useId();
  const [door, setDoor] = useState<BusinessDoor>('dealer');
  const [error, setError] = useState('');

  function choose(next: BusinessDoor) {
    setDoor(next);
    setError('');
  }

  // Left and right move along Dealer, Service and Parts, choosing as they go.
  function arrows(event: KeyboardEvent<HTMLButtonElement>, at: number) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const to = (at + (event.key === 'ArrowLeft' ? OPEN_DOORS.length - 1 : 1)) % OPEN_DOORS.length;
    const next = OPEN_DOORS[to];
    if (!next) return;
    choose(next);
    const button = event.currentTarget.parentElement?.children[to];
    if (button instanceof HTMLElement) button.focus();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim();
    if (!emailSchema.safeParse(email).success) {
      setError('Enter a valid work email.');
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    onPending(true);
    const page = `${BUSINESS_DOORS[door].area}/login`;
    handOffEmail(email, page);
    router.push(page as Route);
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-busy={pending}>
      <div className={s.kinds} role="group" aria-label="Business type">
        {OPEN_DOORS.map((d, i) => (
          <button
            key={d}
            type="button"
            aria-pressed={door === d}
            disabled={pending}
            onClick={() => choose(d)}
            onKeyDown={(event) => arrows(event, i)}
          >
            {BUSINESS_DOORS[d].name}
          </button>
        ))}
      </div>
      <label className={s.field}>
        Work email
        <input
          type="email"
          name="email"
          placeholder="name@company.com"
          inputMode="email"
          enterKeyHint="go"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          readOnly={pending}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={() => setError('')}
        />
      </label>
      {error ? (
        <p id={errorId} className={s.error} role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className={s.primary} disabled={pending}>
        {pending ? 'Continuing…' : 'Continue'}
      </button>
    </form>
  );
}

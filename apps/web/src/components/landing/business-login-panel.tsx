'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { emailSchema } from '@carza/shared';
import { handOffBusinessEmail } from '@/lib/business-email-handoff';
import { BUSINESS_DOORS, OPEN_DOORS, type BusinessDoor } from '@/lib/business-doors';
import s from './welcome.module.css';

/**
 * Business login, from the owner's approved design (2026-12-18): a form over the welcome screen with
 * Dealer, Service or Parts (Dealer first) and a work email, under the screen's own `logo` and cover.
 * Continue opens that kind's own login page with the email already in it; the password and every
 * check of who may do what stay there, so the kind chosen here only decides which page opens.
 * Switching kinds keeps what was typed. Close, or Escape, goes back with nothing sent, and opening it
 * again starts blank.
 */
export function BusinessLoginPanel({ logo }: { logo: ReactNode }) {
  const router = useRouter();
  const panel = useRef<HTMLDialogElement>(null);
  // Closed whenever the screen goes away, so a page kept for later never holds the rest inert.
  useEffect(() => {
    const open = panel.current;
    return () => open?.close();
  }, []);
  const errorId = useId();
  const [door, setDoor] = useState<BusinessDoor>('dealer');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  function choose(next: BusinessDoor) {
    setDoor(next);
    setError('');
  }

  function reset() {
    panel.current?.querySelector('form')?.reset();
    choose('dealer');
    setPending(false);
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
    setPending(true);
    handOffBusinessEmail(email);
    router.push(`${BUSINESS_DOORS[door].area}/login` as Route);
  }

  return (
    <>
      <button
        type="button"
        className={s.btn}
        aria-haspopup="dialog"
        onClick={() => {
          reset();
          panel.current?.showModal();
          panel.current?.scrollTo(0, 0);
        }}
      >
        Business login
      </button>
      <dialog
        ref={panel}
        className={s.panel}
        aria-label="Business login"
        onClose={reset}
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <div className={s.screen}>
          <div className={s.art} aria-hidden>
            <div className={s.brand}>
              {logo}
              <p className={s.tagline}>
                Cars <b>·</b> Culture <b>·</b> Community
              </p>
            </div>
            <div className={s.shot} />
          </div>
          <form className={s.form} onSubmit={onSubmit} noValidate aria-busy={pending}>
            <div className={s.heading}>
              <h2>Business login</h2>
              <button
                type="button"
                className={s.close}
                aria-label="Close business login"
                disabled={pending}
                onClick={() => panel.current?.close()}
              >
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path d="m6 6 12 12M6 18 18 6" />
                </svg>
              </button>
            </div>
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
            <button type="submit" className={s.continue} disabled={pending}>
              {pending ? 'Continuing…' : 'Continue'}
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d="M4 12h16m-7-7 7 7-7 7" />
              </svg>
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}

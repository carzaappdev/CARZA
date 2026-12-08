'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { waitlistSchema, type ActionResult, type WaitlistResult } from '@carza/shared';
import { cn } from '@/lib/utils';

type State =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'error'; message: string }
  | ({ kind: 'done'; email: string } & WaitlistResult);

const NETWORK_ERROR = 'We couldn’t reach CARZA. Check your connection and try again.';
const SERVER_ERROR = 'Something went wrong on our side. Please try again.';

const field =
  'h-12 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-4 text-base text-white ' +
  'placeholder:text-neutral-600 transition-colors outline-none hover:border-neutral-500 ' +
  'focus-visible:border-white focus-visible:ring-2 focus-visible:ring-white/30 ' +
  'aria-[invalid=true]:border-red-400 disabled:opacity-60';

/** The founding member waitlist form. Success shows only after the server confirms the signup is saved. */
export function WaitlistForm() {
  const id = useId();
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const emailRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const submitting = state.kind === 'submitting';

  // Move focus to the confirmation so screen readers announce it and keyboard users aren't stranded.
  useEffect(() => {
    if (state.kind === 'done') doneRef.current?.focus();
  }, [state.kind]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    const parsed = waitlistSchema.safeParse({ email, firstName });
    if (!parsed.success) {
      const errors = parsed.error.flatten().fieldErrors;
      setEmailError(errors.email?.[0] ?? null);
      setNameError(errors.firstName?.[0] ?? null);
      setState({ kind: 'idle' });
      if (errors.email) emailRef.current?.focus();
      return;
    }
    setEmailError(null);
    setNameError(null);
    setState({ kind: 'submitting' });

    let result: ActionResult<WaitlistResult>;
    try {
      const res = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      result = (await res.json()) as ActionResult<WaitlistResult>;
    } catch {
      setState({ kind: 'error', message: NETWORK_ERROR });
      return;
    }
    if (result.ok) {
      setState({ kind: 'done', email: parsed.data.email, ...result.data });
      return;
    }
    if (result.error.code === 'VALIDATION') {
      setEmailError(result.error.fieldErrors?.email?.[0] ?? result.error.message);
      setNameError(result.error.fieldErrors?.firstName?.[0] ?? null);
      setState({ kind: 'idle' });
      return;
    }
    setState({
      kind: 'error',
      message: result.error.code === 'RATE_LIMITED' ? result.error.message : SERVER_ERROR,
    });
  }

  if (state.kind === 'done') {
    const already = state.status === 'exists';
    return (
      <div role="status" className="mt-10 border-t border-neutral-800 pt-10 text-center">
        <h2
          ref={doneRef}
          tabIndex={-1}
          className="font-display text-2xl font-extrabold -mr-[0.12em] tracking-[0.12em] outline-none"
        >
          {already ? 'YOU’RE ALREADY ON THE LIST.' : 'YOU’RE ON THE LIST.'}
        </h2>
        <p className="mt-4 text-base leading-relaxed text-neutral-400">
          {already
            ? 'This email is already on the CARZA founding member waitlist. We’ll be in touch with launch updates and early-access announcements.'
            : 'Thanks for joining the CARZA founding member waitlist. We’ll be in touch with launch updates and early-access announcements.'}
        </p>
        {state.emailed ? (
          <p className="mt-4 text-sm break-words text-neutral-500">
            We’ve sent a confirmation to {state.email}.
          </p>
        ) : null}
      </div>
    );
  }

  const emailErrorId = `${id}-email-error`;
  const nameErrorId = `${id}-name-error`;
  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="mt-10 flex flex-col gap-5"
      aria-busy={submitting}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-email`} className="text-sm font-medium text-neutral-300">
          Email address
        </label>
        <input
          ref={emailRef}
          id={`${id}-email`}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          required
          maxLength={254}
          placeholder="you@example.com"
          value={email}
          disabled={submitting}
          onChange={(e) => {
            setEmail(e.target.value);
            if (emailError) setEmailError(null);
          }}
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? emailErrorId : undefined}
          className={field}
        />
        {emailError ? (
          <p id={emailErrorId} className="text-sm text-red-400">
            {emailError}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-name`} className="text-sm font-medium text-neutral-300">
          First name <span className="font-normal text-neutral-500">(optional)</span>
        </label>
        <input
          id={`${id}-name`}
          name="firstName"
          type="text"
          autoComplete="given-name"
          autoCapitalize="words"
          enterKeyHint="send"
          maxLength={60}
          value={firstName}
          disabled={submitting}
          onChange={(e) => {
            setFirstName(e.target.value);
            if (nameError) setNameError(null);
          }}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? nameErrorId : undefined}
          className={field}
        />
        {nameError ? (
          <p id={nameErrorId} className="text-sm text-red-400">
            {nameError}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={submitting}
        className={cn(
          'mt-1 h-13 w-full rounded-lg bg-white px-6 text-base font-semibold text-black transition-colors',
          'outline-none hover:bg-neutral-200 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black',
          'disabled:cursor-wait disabled:opacity-70',
        )}
      >
        {submitting ? 'Joining…' : 'Join the Waitlist'}
      </button>

      {state.kind === 'error' ? (
        <p
          role="alert"
          className="rounded-lg border border-red-400/40 px-4 py-3 text-sm text-red-300"
        >
          {state.message}
        </p>
      ) : null}

      <p className="text-center text-sm text-neutral-500">
        We’ll email you about CARZA’s launch and early access.
      </p>
    </form>
  );
}

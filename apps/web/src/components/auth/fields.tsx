'use client';

import {
  useEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { ArrowRightIcon, EyeIcon, EyeOffIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  name: string;
  error?: ReactNode;
  hint?: string;
  /** Rendered inside the input's box (e.g. a show-password toggle on the right, an "@" on the left). */
  children?: ReactNode;
};

export function Field({ label, name, error, hint, children, className, ...input }: FieldProps) {
  const errorId = `${name}-error`;
  const hintId = `${name}-hint`;
  const describedBy =
    [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={name} className="text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <input
          id={name}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'border-input placeholder:text-muted-foreground/70 aria-invalid:border-destructive aria-invalid:ring-destructive/15 hover:border-foreground/40 focus-visible:border-foreground focus-visible:ring-foreground/10 h-12 w-full rounded-full border bg-transparent px-5 text-base transition outline-none focus-visible:ring-4',
            className,
          )}
          {...input}
        />
        {children}
      </div>
      {error ? (
        <p id={errorId} className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The @username field: on the Join form (read with the form) and in setup (given a value). It is not
 * the sign-in name (that is the email), so browsers aren't asked to save it as one.
 */
export function UsernameField(props: Omit<FieldProps, 'label' | 'name'>) {
  return (
    <Field
      label="Username"
      name="username"
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      // Room for the "@" people type in front of it.
      maxLength={31}
      placeholder="yourname"
      required
      className="pl-10"
      hint="3–30 characters: letters, numbers and underscores."
      {...props}
    >
      <span
        aria-hidden
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-5 -translate-y-1/2"
      >
        @
      </span>
    </Field>
  );
}

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: ReactNode;
  name: string;
  error?: string;
  hint?: string;
  /** The first, empty choice (e.g. "Select a state"). */
  placeholder: string;
  options: readonly (readonly [value: string, label: string])[];
};

/** A native dropdown that looks like `Field`. Native, so phones show their own picker. */
export function SelectField({
  label,
  name,
  error,
  hint,
  placeholder,
  options,
  className,
  ...select
}: SelectFieldProps) {
  const errorId = `${name}-error`;
  const hintId = `${name}-hint`;
  const describedBy =
    [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={name} className="text-sm font-semibold">
        {label}
      </label>
      <select
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          'border-input aria-invalid:border-destructive aria-invalid:ring-destructive/15 hover:border-foreground/40 focus-visible:border-foreground focus-visible:ring-foreground/10 bg-background h-12 w-full rounded-full border px-4 text-base transition outline-none focus-visible:ring-4',
          className,
        )}
        {...select}
      >
        <option value="">{placeholder}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      {error ? (
        <p id={errorId} className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormMessage({ tone, children }: { tone: 'error' | 'success'; children: string }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={
        tone === 'error'
          ? 'bg-destructive/10 text-destructive rounded-xl px-4 py-3 text-sm'
          : 'bg-success/10 text-success rounded-xl px-4 py-3 text-sm'
      }
    >
      {children}
    </p>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: string }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="bg-foreground text-background hover:bg-foreground/90 mt-2 flex h-14 items-center justify-center gap-2 rounded-full font-semibold transition active:scale-[0.99] disabled:opacity-60"
    >
      {pending ? 'Please wait…' : children}
      {pending ? null : <ArrowRightIcon className="size-4" aria-hidden />}
    </button>
  );
}

/** Moves focus to the first invalid field after validation fails, so the error is announced. */
export function useFocusFirstInvalid(errors: Record<string, unknown>) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [errors]);
  return formRef;
}

/** Password input with a Show/Hide switch under it, so people can check what they typed on a phone keyboard. */
export function PasswordField(props: Omit<FieldProps, 'type' | 'children'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOffIcon : EyeIcon;
  return (
    <div className="flex flex-col gap-2">
      <Field {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        className="focus-visible:ring-ring/50 flex items-center gap-1.5 self-end rounded-full px-2 py-1 text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <Icon className="size-4" aria-hidden />
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

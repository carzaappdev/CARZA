'use client';

import { useState, useTransition } from 'react';
import { ArrowRightIcon } from 'lucide-react';
import { chooseUsernameSchema } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { chooseUsername } from '@/lib/actions/profile';
import { createClient } from '@/lib/supabase/browser';

/**
 * First-run setup, for someone who joined without choosing a username: Google makes the account
 * before Carza can ask. `current` is the one that was made up for them, there to be changed.
 * `onDone` moves setup on once a username is saved.
 */
export function ChooseUsername({
  current,
  cta,
  onDone,
}: {
  current: string;
  /** The setup flow's own button styling. */
  cta: string;
  onDone: () => void;
}) {
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    const parsed = chooseUsernameSchema.safeParse({ username: value });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check that username.');
    setError(null);
    startTransition(async () => {
      const result = await chooseUsername(parsed.data);
      if (!result.ok) return setError(result.error.message);
      // Kept with the account, so setup doesn't ask again. Not worth stopping over if it fails to save.
      await createClient().auth.updateUser({ data: { username: result.data.username } });
      onDone();
    });
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-2xl font-bold tracking-tight">Choose your username.</h1>
        <p className="text-muted-foreground text-[15px]">
          It’s how people find and mention you on Carza. You can change it later in Settings.
        </p>
      </header>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="username" className="text-sm font-medium">
          Username
        </label>
        <span className="relative">
          <span
            aria-hidden
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-base"
          >
            @
          </span>
          <input
            id="username"
            value={value}
            onChange={(e) => setValue(e.target.value.toLowerCase())}
            maxLength={31}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'username-error' : 'username-hint'}
            className="focus-visible:ring-ring/50 aria-[invalid=true]:border-destructive h-12 w-full rounded-full border bg-transparent pr-4 pl-10 text-base outline-none focus-visible:ring-[3px]"
          />
        </span>
        {error ? (
          <p id="username-error" className="text-destructive text-sm">
            {error}
          </p>
        ) : (
          <p id="username-hint" className="text-muted-foreground text-xs">
            3–30 characters: letters, numbers and underscores.
          </p>
        )}
      </div>
      <Button type="submit" size="lg" className={cta} disabled={pending}>
        {pending ? (
          'Saving…'
        ) : (
          <>
            Continue <ArrowRightIcon aria-hidden />
          </>
        )}
      </Button>
    </form>
  );
}

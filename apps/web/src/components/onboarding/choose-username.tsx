'use client';

import { useState, useTransition } from 'react';
import { ArrowRightIcon } from 'lucide-react';
import { chooseUsernameSchema } from '@carza/shared';
import { UsernameField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { chooseUsername } from '@/lib/actions/profile';

/**
 * First-run setup, for someone who joined without choosing a username: Google or Apple makes the
 * account before Carza can ask. `current` is the one that was made up for them, there to be changed.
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
      onDone();
    });
  }

  return (
    <form
      method="post"
      noValidate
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
      <UsernameField
        value={value}
        onChange={(e) => setValue(e.target.value.toLowerCase())}
        error={error}
      />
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

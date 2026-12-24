'use client';

import type { ReactNode } from 'react';
import { currentSubscription } from '@/lib/push-client';

/**
 * The form around every "Sign out" button. Signing out also stops this device's alerts, so a shared
 * phone doesn't keep getting yours.
 */
export function SignOutForm({
  action,
  children,
}: {
  action: () => Promise<void>;
  children: ReactNode;
}) {
  return (
    <form
      action={action}
      onSubmit={() => void currentSubscription().then((sub) => sub?.unsubscribe())}
    >
      {children}
    </form>
  );
}

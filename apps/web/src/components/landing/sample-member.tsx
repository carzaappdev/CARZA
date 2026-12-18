'use client';

import { useFormStatus } from 'react-dom';
import { continueAsSampleMember } from '@/app/auth/actions';
import { cn } from '@/lib/utils';

/**
 * Preview builds only: "Continue as sample member", at the top of the welcome screen, signs this
 * browser in as the preview's sample account in one tap (see previewSampleMember). Out of the way of
 * the screen's own buttons, which stay exactly as on the live app.
 */
export function SampleMember({ className }: { className?: string }) {
  return (
    <form action={continueAsSampleMember} className={className}>
      <Submit />
    </form>
  );
}

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(
        'focus-visible:ring-ring/50 h-10 rounded-full border border-current/25 px-4 text-sm font-semibold outline-none hover:bg-current/10 focus-visible:ring-[3px]',
        pending && 'opacity-60',
      )}
    >
      {pending ? 'Signing in…' : 'Continue as sample member'}
    </button>
  );
}

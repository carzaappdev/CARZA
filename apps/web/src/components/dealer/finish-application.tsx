'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { finishDealerApplication } from '@/lib/actions/dealer';

/**
 * Shown for a moment to a new dealer account arriving signed in for the first time: sends the
 * application they filled in on Create Dealer Account, then shows where it stands. If something in it
 * needs fixing, the form opens with their answers still in place.
 */
export function FinishApplication() {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void finishDealerApplication().then((result) => {
      const problem = result.ok ? result.data.problem : 'failed';
      router.replace(
        (problem ? `/dealer/join?problem=${problem}` : '/dealer/application') as Route,
      );
      router.refresh();
    });
  }, [router]);
  return (
    <div
      className="flex min-h-[50dvh] flex-col items-center justify-center gap-3 text-center"
      role="status"
    >
      <span
        aria-hidden
        className="border-muted border-t-foreground size-8 animate-spin rounded-full border-[3px]"
      />
      <p className="font-display text-lg font-bold">Sending your application to CARZA…</p>
    </div>
  );
}

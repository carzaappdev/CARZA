'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { finishDealerApplication } from '@/lib/actions/dealer';
import { finishShopApplication } from '@/lib/actions/shop';

const DOORS = {
  dealer: { area: '/dealer', finish: finishDealerApplication },
  service: { area: '/service-shop', finish: () => finishShopApplication('service') },
  parts: { area: '/parts-shop', finish: () => finishShopApplication('parts') },
} as const;

/**
 * Shown for a moment to a new business account arriving signed in for the first time: sends the
 * application they filled in on Create Dealer, Service or Parts Account, then shows where it stands.
 * If something in it needs fixing, the form opens with their answers still in place.
 */
export function FinishApplication({ door = 'dealer' }: { door?: keyof typeof DOORS }) {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const { area, finish } = DOORS[door];
    void finish().then((result) => {
      const problem = result.ok ? result.data.problem : 'failed';
      router.replace(
        (problem ? `${area}/join?problem=${problem}` : `${area}/application`) as Route,
      );
      router.refresh();
    });
  }, [router, door]);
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

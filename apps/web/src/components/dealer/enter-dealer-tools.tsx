'use client';

import { useEffect } from 'react';
import { enterDealerTools } from '@/lib/actions/dealer-door';

/**
 * The dealer area renders this while the browser isn't marked as working in this dealership yet. It
 * asks the server for the mark once; the server decides (see enterDealerTools).
 */
export function EnterDealerTools({ dealershipId }: { dealershipId: string }) {
  useEffect(() => {
    // Without the mark the dealer screens still work: only the tabs elsewhere are the members'.
    void enterDealerTools(dealershipId).catch(() => undefined);
  }, [dealershipId]);
  return null;
}

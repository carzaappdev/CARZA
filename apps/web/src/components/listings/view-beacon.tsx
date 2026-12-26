'use client';

import { useEffect } from 'react';
import { recordListingView } from '@/lib/actions/dealer-inventory';

/**
 * Tells the seller's numbers that someone looked at this car. It waits two seconds, so a page that is
 * opened and closed at once doesn't count, and the server counts each member, and each visitor without
 * an account, once a day. Rendered only for a car that is on sale; it draws nothing.
 */
export function ListingViewBeacon({ listingId }: { listingId: string }) {
  useEffect(() => {
    const timer = window.setTimeout(() => void recordListingView({ listingId }), 2000);
    return () => window.clearTimeout(timer);
  }, [listingId]);
  return null;
}

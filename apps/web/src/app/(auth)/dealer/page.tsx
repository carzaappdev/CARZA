import type { Metadata } from 'next';
import { BusinessEntry } from '@/components/dealer/business-entry';

export const metadata: Metadata = { title: 'Dealer Tools' };

/** The dealer front door, for someone who is signed in (see BusinessEntry). */
export default function DealerEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string | string[] }>;
}) {
  return <BusinessEntry door="dealer" searchParams={searchParams} />;
}

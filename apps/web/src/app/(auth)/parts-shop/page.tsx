import type { Metadata } from 'next';
import { BusinessEntry } from '@/components/dealer/business-entry';

export const metadata: Metadata = { title: 'Parts Tools' };

/** The parts front door, for someone who is signed in (see BusinessEntry). */
export default function PartsEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string | string[] }>;
}) {
  return <BusinessEntry door="parts" searchParams={searchParams} />;
}

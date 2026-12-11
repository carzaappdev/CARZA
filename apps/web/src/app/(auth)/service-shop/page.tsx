import type { Metadata } from 'next';
import { BusinessEntry } from '@/components/dealer/business-entry';

export const metadata: Metadata = { title: 'Service Tools' };

/** The service front door, for someone who is signed in (see BusinessEntry). */
export default function ServiceEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string | string[] }>;
}) {
  return <BusinessEntry door="service" searchParams={searchParams} />;
}

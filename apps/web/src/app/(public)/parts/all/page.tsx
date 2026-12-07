import type { Metadata } from 'next';
import { PartsResults } from '@/components/parts/results';

export const metadata: Metadata = { title: 'All parts' };

/** The whole parts catalog (full experience only; see lib/stage). */
export default async function AllPartsPage({
  searchParams,
}: {
  searchParams: Promise<{ car?: string | string[] }>;
}) {
  return (
    <PartsResults
      path="/parts/all"
      title="All parts"
      categories={null}
      pick={(await searchParams).car}
    />
  );
}

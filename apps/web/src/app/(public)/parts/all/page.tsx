import type { Metadata } from 'next';
import { PartsStore } from '@/components/parts/store';

export const metadata: Metadata = { title: 'All parts' };

/** The whole parts catalog as a store (full experience only; see lib/stage). */
export default async function AllPartsPage({
  searchParams,
}: {
  searchParams: Promise<{ car?: string | string[] }>;
}) {
  return <PartsStore pick={(await searchParams).car} />;
}

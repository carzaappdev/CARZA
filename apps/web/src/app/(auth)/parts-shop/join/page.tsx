import type { Metadata } from 'next';
import { ShopJoin } from '@/components/dealer/shop-join';

export const metadata: Metadata = { title: 'Create Parts Account' };

/** Create Parts Account (see ShopJoin). */
export default function PartsJoinPage({
  searchParams,
}: {
  searchParams: Promise<{ problem?: string | string[]; b?: string | string[] }>;
}) {
  return <ShopJoin kind="parts" searchParams={searchParams} />;
}

import type { Metadata } from 'next';
import { ShopJoin } from '@/components/dealer/shop-join';

export const metadata: Metadata = { title: 'Create Service Account' };

/** Create Service Account (see ShopJoin). */
export default function ServiceJoinPage({
  searchParams,
}: {
  searchParams: Promise<{ problem?: string | string[]; b?: string | string[] }>;
}) {
  return <ShopJoin kind="service" searchParams={searchParams} />;
}

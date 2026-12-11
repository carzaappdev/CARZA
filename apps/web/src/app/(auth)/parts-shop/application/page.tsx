import type { Metadata } from 'next';
import { ShopApplicationStatus } from '@/components/dealer/shop-application-pages';

export const metadata: Metadata = { title: 'Parts application' };

/** Where a parts shop's application stands, for its owner (see ShopApplicationStatus). */
export default function PartsApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  return <ShopApplicationStatus kind="parts" searchParams={searchParams} />;
}

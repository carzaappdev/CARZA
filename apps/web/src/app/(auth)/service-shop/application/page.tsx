import type { Metadata } from 'next';
import { ShopApplicationStatus } from '@/components/dealer/shop-application-pages';

export const metadata: Metadata = { title: 'Service application' };

/** Where a service shop's application stands, for its owner (see ShopApplicationStatus). */
export default function ServiceApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  return <ShopApplicationStatus kind="service" searchParams={searchParams} />;
}

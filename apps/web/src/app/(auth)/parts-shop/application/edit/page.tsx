import type { Metadata } from 'next';
import { ShopApplicationEdit } from '@/components/dealer/shop-application-pages';

export const metadata: Metadata = { title: 'Update application' };

/** Corrects a parts shop application that is still open (see ShopApplicationEdit). */
export default function EditPartsApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  return <ShopApplicationEdit kind="parts" searchParams={searchParams} />;
}

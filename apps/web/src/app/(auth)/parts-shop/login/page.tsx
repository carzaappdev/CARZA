import type { Metadata } from 'next';
import { BusinessLogin } from '@/components/dealer/business-login';
import type { AuthSearchParams } from '../../search-params';

export const metadata: Metadata = { title: 'Parts Login' };

/** Parts Login, on the first welcome screen next to Dealer and Service Login (see BusinessLogin). */
export default function PartsLoginPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <BusinessLogin door="parts" searchParams={searchParams} />;
}

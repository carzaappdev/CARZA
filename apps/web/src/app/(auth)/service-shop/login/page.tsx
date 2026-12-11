import type { Metadata } from 'next';
import { BusinessLogin } from '@/components/dealer/business-login';
import type { AuthSearchParams } from '../../search-params';

export const metadata: Metadata = { title: 'Service Login' };

/** Service Login, on the first welcome screen next to Dealer Login (see BusinessLogin). */
export default function ServiceLoginPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <BusinessLogin door="service" searchParams={searchParams} />;
}

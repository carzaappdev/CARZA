import type { Metadata } from 'next';
import { BusinessLogin } from '@/components/dealer/business-login';
import type { AuthSearchParams } from '../../search-params';

export const metadata: Metadata = { title: 'Dealer Login' };

/** Dealer Login (see BusinessLogin: the same page serves the Service and Parts logins). */
export default function DealerLoginPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <BusinessLogin door="dealer" searchParams={searchParams} />;
}

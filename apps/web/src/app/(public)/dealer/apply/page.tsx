import type { Metadata } from 'next';
import { DealerApplyForm } from '@/components/dealer/apply-form';
import { PageHeader } from '@/components/layout/page-header';
import { requireUser } from '@/lib/auth';

export const metadata: Metadata = { title: 'Become a dealer' };

/** Apply to list a dealership on Carza. Signed-in members only; an admin verifies each application. */
export default async function BecomeADealerPage() {
  await requireUser('/dealer/apply');
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-8 sm:px-6">
      <PageHeader
        title="Become a dealer"
        description="Tell us about your dealership. Carza reviews every application before it goes public."
      />
      <DealerApplyForm />
    </div>
  );
}

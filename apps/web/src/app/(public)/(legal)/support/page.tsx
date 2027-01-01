import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactEmail } from '@/components/legal/contact';
import { LegalPage, LegalSection } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Support',
  description: 'Help with your Carza account, alerts and reports, and how to reach us.',
};

const link = 'text-foreground font-semibold underline underline-offset-4';

/** Open to everyone. The App Store asks for an address like this one, and shows it on the app's page. */
export default function SupportPage() {
  return (
    <LegalPage
      title="Support"
      current="/support"
      updated={null}
      intro="Most things you can do yourself in Carza, and this page says where. For anything else, write to us."
    >
      <LegalSection title="Write to us">
        <p>
          Email <ContactEmail /> with your @username and what happened. A screenshot helps.
        </p>
      </LegalSection>
      <LegalSection title="Your account">
        <ul>
          <li>
            <strong>Forgot your password?</strong> Choose “Forgot password?” on the{' '}
            <Link href="/sign-in" className={link}>
              sign-in page
            </Link>{' '}
            and we email you a link.
          </li>
          <li>
            <strong>Your profile, ZIP code, alerts and blocked accounts</strong> are in Settings, in
            your account menu. So is “Sign out of all devices”, for a phone you lost.
          </li>
          <li>
            <strong>Download your data or delete your account</strong> at the end of Settings.
            Deleting it takes your profile, posts, reels, events and garage off Carza for good.
          </li>
        </ul>
      </LegalSection>
      <LegalSection title="When something isn’t right">
        <ul>
          <li>
            <strong>Report it:</strong> choose Report on the post, reel, comment, event, car,
            business, message or profile. Reports are private.
          </li>
          <li>
            <strong>Block someone</strong> on their profile, and neither of you sees the other on
            Carza.
          </li>
          <li>
            <strong>An intimate image of you?</strong>{' '}
            <Link href="/image-removal" className={link}>
              Ask us to take it down
            </Link>
            . You don’t need an account.
          </li>
          <li>If someone is in danger, call 911 first.</li>
        </ul>
      </LegalSection>
    </LegalPage>
  );
}

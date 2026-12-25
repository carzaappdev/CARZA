import type { Metadata } from 'next';
import Link from 'next/link';
import { REMOVAL_HOURS } from '@carza/shared';
import { ContactEmail } from '@/components/legal/contact';
import { LegalPage, LegalSection } from '@/components/legal/legal-page';
import { RemovalForm } from '@/components/safety/removal-form';
import { clientEnv } from '@/env/client';

export const metadata: Metadata = {
  title: 'Ask us to take down an intimate image',
  description:
    'If an intimate image of you was shared on Carza without your consent, ask us to take it down. You don’t need an account.',
};

const link = 'text-foreground font-semibold underline underline-offset-4';

/**
 * Open to everyone, in every build: the person asking may never have had a Carza account. The report
 * sheet sends the path of what someone was about to report (`?where=`), and it is filled in as a link.
 */
export default async function ImageRemovalPage({ searchParams }: PageProps<'/image-removal'>) {
  const { where } = await searchParams;
  return (
    <LegalPage
      title="Ask us to take down an intimate image"
      current="/image-removal"
      updated={null}
      intro="If a nude or sexual photo or video of you was shared on Carza without your consent, tell us and we’ll take it down. That includes ones made or changed with AI. You don’t need a Carza account."
    >
      <LegalSection title="What happens">
        <ul>
          <li>
            We take it down as soon as we can, and within {REMOVAL_HOURS} hours of your request. We
            look for identical copies on Carza and take those down too.
          </li>
          <li>
            We write to the email address you give us when it’s done. If we can’t find it from what
            you tell us, we write to ask.
          </li>
          <li>
            Then we delete it for good. Only where the person shown was under 18 do we keep a
            private copy: we have to report that, and the authorities may need it.
          </li>
          <li>
            Only Carza’s team reads your request. We keep it as a record of what we did, and we
            don’t tell whoever shared the image who asked.
          </li>
        </ul>
        <p>
          For anything else that breaks our{' '}
          <Link href="/guidelines" className={link}>
            Community Guidelines
          </Link>
          , use Report on the post, the message or the profile.
        </p>
      </LegalSection>
      <LegalSection title="Your request">
        <RemovalForm
          where={
            typeof where === 'string' && where.startsWith('/')
              ? new URL(clientEnv.NEXT_PUBLIC_SITE_URL).origin + where
              : ''
          }
        />
        <p>
          If you can’t use this form, write to <ContactEmail /> with the same details.
        </p>
      </LegalSection>
      <LegalSection title="More help">
        <p>
          If someone is threatening you, contact the police; in an emergency, call 911. If the
          person shown was under 18, the National Center for Missing &amp; Exploited Children’s free
          service{' '}
          <a href="https://takeitdown.ncmec.org" className={link}>
            Take It Down
          </a>{' '}
          can help get the image off other apps. For adults,{' '}
          <a href="https://stopncii.org" className={link}>
            StopNCII.org
          </a>{' '}
          does the same.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

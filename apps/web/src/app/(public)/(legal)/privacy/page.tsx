import type { Metadata } from 'next';
import { ContactBlock, ContactEmail } from '@/components/legal/contact';
import { LEGAL_ENTITY } from '@/components/legal/legal';
import { LegalPage, LegalSection } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'What Carza collects, why, and the choices you have.',
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      current="/privacy"
      intro={`${LEGAL_ENTITY} (“Carza”, “we”, “us”) runs Carza, a social app for car people, so much of what you share is public by design. This policy explains what we collect, why, who we share it with, how long we keep it, and the choices you have. We do not sell or rent your personal information, we do not share it for targeted advertising, and we do not show ads.`}
    >
      <LegalSection title="What you give us">
        <ul>
          <li>
            <strong>Account details:</strong> your name, email address and password (stored only as
            a secure hash), or the name and email Google or Apple share with us if you sign in with
            them; and which version of our Terms you agreed to, and when.
          </li>
          <li>
            <strong>Profile:</strong> display name, username, bio, photo, city and region, and the
            cars, builds and parts in your garage.
          </li>
          <li>
            <strong>Content:</strong> posts, photos, reels, comments, likes, follows, events, RSVPs
            and the cars you bring to events.
          </li>
          <li>
            <strong>Messages:</strong> the direct messages you send and receive, and when you last
            read each conversation.
          </li>
          <li>
            <strong>Location you choose:</strong> the home ZIP code you enter and the addresses of
            events you host.
          </li>
          <li>
            <strong>Reports and blocks</strong> you make, including a copy of the reported content.
          </li>
          <li>
            <strong>Requests to take down an intimate image:</strong> what you write, your name and
            your email address, which only our team reads and we keep as a record of what we did,
            and a scrambled code made from your IP address, to prevent misuse, which we delete
            within two days. You don’t need an account to send one. Once the request is closed we
            delete the image itself, unless the person shown was under 18: that we have to report,
            and we keep it for the authorities.
          </li>
          <li>
            <strong>Messages to us</strong>, such as support, privacy or copyright requests.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="What we collect automatically">
        <ul>
          <li>
            <strong>Device location, only when you ask.</strong> If you tap “Use my location” to
            find nearby events, your browser asks your permission and then shares an approximate
            location (rounded to about 1 km). We use it for that search and do not save it to your
            account.
          </li>
          <li>
            <strong>Technical logs</strong> from our hosting providers, such as IP address, browser
            and device type, pages and searches requested, and errors. We use them for security and
            to fix problems.
          </li>
          <li>
            <strong>Activity on Carza</strong>, such as reel and car views, so creators and sellers
            see how many people looked, and who invited you, if you joined through an invite link.
            If you look at a car for sale without an account, we count it once a day for the seller,
            using a scrambled code made from your IP address that we delete within two days.
          </li>
          <li>
            <strong>Push notification details</strong>, if you turn on alerts: a delivery address
            for your iPhone, or one with keys from your browser, so we can send notifications to
            that device.
          </li>
          <li>
            <strong>Cookies and local storage</strong> that keep you signed in, remember your ZIP
            code, theme and who invited you, remember which notices and alerts you’ve seen, help
            count reel views once per viewer and, if you don’t have an account, count how long
            you’ve looked around Community today (kept only on your device). Some of these stay only
            on your device. We do not use advertising, analytics or cross-site tracking cookies.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="What is public">
        <p>
          Your profile, posts, reels, events, comments, likes, follows, RSVPs and garage are visible
          to anyone, including people without an account, and may appear in search engines and link
          previews. Event addresses are shown to everyone who can see the event. A private event,
          its RSVPs and its discussion are seen only by its host, the people on its guest list and
          Carza’s moderators, and are kept out of search engines and link previews; anyone else who
          opens it sees only that it is private and who hosts it. Your messages, email address, ZIP
          code, blocks and reports are not public. Think before you share where you live or park.
        </p>
        <p>
          If you choose a name for the Coastal Drive leaderboard, we store that name with your best
          top speed and show both to everyone; it is not linked to your email address, and you can
          ask us to remove it.
        </p>
      </LegalSection>

      <LegalSection title="How we use it">
        <ul>
          <li>To run Carza: show your content, build your feed, and deliver messages.</li>
          <li>To show nearby events and people, using the ZIP code or location you give us.</li>
          <li>To send notifications and account emails, such as sign-in links and resets.</li>
          <li>
            To keep people safe: prevent spam and abuse, enforce our terms, and review reports.
          </li>
          <li>To fix problems and improve Carza.</li>
          <li>To meet legal obligations and protect our rights.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Who we share it with">
        <p>We share personal information only with:</p>
        <ul>
          <li>
            Service providers that run Carza for us: Supabase (database, sign-in and file storage),
            Vercel (hosting) and Resend (email). They may use it only to provide their service to
            us.
          </li>
          <li>
            The push service of your browser or iPhone (for example Apple, Google or Mozilla), to
            deliver notifications you turned on.
          </li>
          <li>Google or Apple, if you choose to sign in with them.</li>
          <li>
            Cloudflare, whose Turnstile service checks that a person, not a bot, is signing in,
            joining or asking us for an email. It sees your IP address and technical details about
            your browser, and may also use them to get better at telling bots from people: see its{' '}
            <a href="https://www.cloudflare.com/turnstile-privacy-policy/">
              Turnstile Privacy Addendum
            </a>
            .
          </li>
          <li>
            Authorities or others, when the law requires it, or when needed to protect someone’s
            safety or our rights.
          </li>
          <li>A buyer or successor, if Carza is ever sold or merged, under this policy.</li>
        </ul>
        <p>Your information is stored and processed in the United States.</p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          We keep your information while your account is open. When you delete content, it is
          removed from Carza right away and from backups over time. When you delete your account,
          your profile, content and garage are deleted. Messages you sent stay in the other person’s
          conversation, with your name and profile removed. Read notifications are deleted after 90
          days. We may keep reports and limited records longer to deal with repeat abuse, resolve
          disputes or meet legal obligations. Hosting logs are kept by our providers for a short
          period.
        </p>
      </LegalSection>

      <LegalSection title="Your choices and rights">
        <ul>
          <li>Edit your profile and delete your posts, reels, comments and events at any time.</li>
          <li>Block people so neither of you sees the other.</li>
          <li>
            Turn push notifications on or off in Settings, or in your browser or your iPhone’s
            settings.
          </li>
          <li>
            Download a copy of your profile, posts, reels, events, follows and garage, or delete
            your account, from Settings at any time.
          </li>
          <li>
            For any other request to access, correct or delete your information, email{' '}
            <ContactEmail />. We will answer within 30 days and may need to confirm it’s you.
          </li>
        </ul>
        <p>
          Depending on where you live, you may have more rights under local law. We will not treat
          you differently for using them.
        </p>
      </LegalSection>

      <LegalSection title="Age limit">
        <p>
          Carza is only for people 18 and older. We do not knowingly collect information from anyone
          under 18, except in a request to take down an intimate image. If you believe someone under
          18 has an account, report the profile or email <ContactEmail /> and we will delete it.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          We protect your information with encryption in transit, access rules on every database
          table, and rate limits against abuse. No service is perfectly secure, so use a strong,
          unique password. If a breach affects your information, we will notify you as the law
          requires.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          The date at the top shows the latest version. If we change this policy in a significant
          way, we will tell you in the app or by email before the change takes effect.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <ContactBlock />
      </LegalSection>
    </LegalPage>
  );
}

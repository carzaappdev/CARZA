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
      intro={`${LEGAL_ENTITY} (“Carza”, “we”, “us”) runs Carza, an app for car people with a community, a marketplace and tools for car businesses. Much of what you share is public by design. This policy explains what we collect, why, who we share it with, how long we keep it, and the choices you have. We do not sell or rent your personal information, we do not share it for targeted advertising, and we do not show ads.`}
    >
      <LegalSection title="What you give us">
        <ul>
          <li>
            <strong>Account details:</strong> your display name, @username, email address and
            password (stored only as a secure hash), or the name and email Google or Apple share
            with us if you sign in with them; and which version of our Terms you agreed to, and
            when.
          </li>
          <li>
            <strong>Setup choices:</strong> the interests and favorite car brands you pick when you
            join, kept with your account, and the home ZIP code you give at “Where do you drive?”.
          </li>
          <li>
            <strong>Profile:</strong> display name, username, bio, photo, banner, city and region,
            and the cars, builds and parts in your garage.
          </li>
          <li>
            <strong>Content:</strong> posts, photos, reels, comments, likes, follows, events, RSVPs,
            the cars you bring to events, and the reviews you write of parts (your stars and
            comment).
          </li>
          <li>
            <strong>Messages:</strong> the messages you send and receive, the posts, reels and
            events you send in them, and when you last read each conversation.
          </li>
          <li>
            <strong>Location you choose:</strong> the home ZIP code you enter, the ZIP code you give
            for a car you sell, and the addresses of events you host.
          </li>
          <li>
            <strong>Reports and blocks</strong> you make, including a copy of the reported content.
            Carza’s review team gets an alert that says what kind of thing was reported and why, not
            who reported it.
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
          <li>
            <strong>The launch waitlist:</strong> if you joined it before launch, your email address
            and first name, to send you launch updates, and a scrambled form of your network address
            used only to limit sign-ups.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Photos and videos">
        <p>
          Photos are re-encoded in your browser before they are uploaded, which removes data
          embedded in the file, such as where it was taken. For MP4 and MOV videos, the location
          tags a phone adds are removed before upload. A separate GPS track, as action cameras and
          dashcams record, is disconnected so that apps no longer read it, but its data can remain
          inside the file. Other video formats are uploaded as they are. Anything you can see or
          hear in a photo or video itself, such as a street sign or a license plate, stays in it.
        </p>
      </LegalSection>

      <LegalSection title="The Marketplace">
        <ul>
          <li>
            <strong>Saved cars:</strong> the cars you save, so you can find them again.
          </li>
          <li>
            <strong>Messages to a business:</strong> when you message a dealership or a shop on
            Carza, your messages are read by that business’s whole team on Carza, not only one
            person.
          </li>
          <li>
            <strong>Test drives:</strong> when you ask for a test drive, your name, the car, the
            times you propose and your note are sent to the dealership’s team. The alerts on their
            devices show your name, the car and the time. The team can write to you about it in
            Messages, also once it is over or cancelled.
          </li>
          <li>
            <strong>Selling your own car:</strong> the car’s details (including its VIN if you enter
            one), mileage, price and photos are public. So is the city of the ZIP code you give.
            Distances to the car are measured from the middle of that city, the same for every
            member’s car there. We never show your ZIP code or your address.
          </li>
          <li>
            <strong>Your phone number, if you add one to a listing:</strong> it is shown to
            signed-in members while the car is on sale, never to visitors. Each member can look up
            only a limited number of sellers’ numbers a day, so we record which cars’ numbers each
            member looked up. We forget your number when you end the listing.
          </li>
          <li>
            <strong>Recent searches:</strong> the last five searches you made on the vehicle search,
            kept with your account so you see them on any device. If you aren’t signed in, they stay
            only in that page and are gone when you reload it.
          </li>
          <li>
            <strong>Views of a car:</strong> we count a view once per signed-in member per car per
            day. To do that we record who viewed which car on which day. The seller sees only the
            totals. If you look at a car for sale without an account, we count it once a day for the
            seller, using a scrambled code made from your IP address that we delete within two days.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Businesses on Carza">
        <p>
          Dealerships, service shops and parts sellers can apply to be listed on Carza. If you apply
          or work for one, we collect:
        </p>
        <ul>
          <li>
            The application: the business’s legal name, license or registration state and number,
            the representative’s name and job title, address, phone, email and website. Carza’s
            review team gets an alert with the business’s name.
          </li>
          <li>
            Documents you upload, such as a license. Only the business’s owners and Carza’s review
            team can open them.
          </li>
          <li>
            Team invitations: the email address of the person invited. We send the invitation
            through our email provider and note it in the business’s activity record.
          </li>
          <li>
            Prices, links and photos a parts business adds to parts in Carza’s catalog. They are
            public while the business shows its price.
          </li>
          <li>
            The business’s activity record: what its team did on Carza. When a member contacts the
            business, the record notes that member’s display name and the car they asked about.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="What we collect automatically">
        <ul>
          <li>
            <strong>Device location, only when you ask.</strong> “Use my location” appears when you
            join, on the Marketplace and for events. If you tap it, your browser asks your
            permission and then shares your position. We round it to about 1 km before we use it, to
            find the nearest ZIP code or results near you. We do not save the position to your
            account; we save only the ZIP code you confirm. When you use it to search, the rounded
            position is part of the page’s web address, so it can appear in our hosting provider’s
            logs.
          </li>
          <li>
            <strong>Technical logs</strong> from our hosting providers, such as IP address, browser
            and device type, pages and searches requested, and errors. We use them for security and
            to fix problems.
          </li>
          <li>
            <strong>Activity on Carza</strong>, such as which reels you watched, so creators see how
            many people watched, and who invited you, if you joined through an invite link.
          </li>
          <li>
            <strong>Push notification details</strong>, if you turn on alerts: a delivery address
            and keys from your browser so we can send notifications to that device.
          </li>
          <li>
            <strong>Emails we send:</strong> a record of each email, with the address, the subject
            and whether it was delivered.
          </li>
          <li>
            <strong>Cookies and local storage</strong> that keep you signed in (or, if you leave
            “Keep me signed in” unticked, sign you out when you close the browser or after 24
            hours), remember your ZIP code, who invited you, that you came in through a business
            login, your Coastal Drive play pass, which notices and alerts you’ve seen, and your
            theme. A business application you’re filling in is kept in that browser tab until you
            send it, and if you don’t have an account, how long you’ve looked around Community today
            is counted on your device. Some of these stay only on your device. We do not use
            advertising, analytics or cross-site tracking cookies. Because we don’t track you across
            other sites, we have nothing to change when your browser sends a “Do Not Track” signal.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="What is public">
        <p>
          Your profile, posts, reels, events, comments, likes, follows, RSVPs and garage are visible
          to anyone, including people without an account, and may appear in search engines and link
          previews. So are the cars you list for sale (with the VIN if you give one, and the city)
          and the verified badge on your profile picture, if Carza has given you one. So are the
          reviews you write of parts, with your name and, if that part is on a car in your garage,
          that car. Event addresses are shown to everyone who can see the event. A private event,
          its RSVPs and its discussion are seen only by its host, the people on its guest list and
          Carza’s moderators, and are kept out of search engines and link previews; anyone else who
          opens it sees only that it is private and who hosts it. Your messages, email address, ZIP
          code, blocks and reports are not public. Think before you share where you live or park.
        </p>
        <p>
          Coastal Drive has a Top 10. If you play while signed in, we save your best top speed, and
          your @username and that speed appear on the Top 10 automatically whenever it is one of the
          ten best. The waitlist’s Top 10 showed the name each player chose. You can ask us to
          remove you from either.
        </p>
      </LegalSection>

      <LegalSection title="How we use it">
        <ul>
          <li>
            To run Carza: show your content, build your feed, list cars and businesses, and deliver
            messages.
          </li>
          <li>
            To show events, cars, shops and people near you, using the ZIP code or location you give
            us.
          </li>
          <li>To review businesses that apply to be listed on Carza.</li>
          <li>To send notifications and account emails, such as sign-in links and resets.</li>
          <li>
            To keep people safe: prevent spam and abuse, enforce our terms, and review reports.
          </li>
          <li>To fix problems and improve Carza.</li>
          <li>To meet legal obligations and protect our rights.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Emails">
        <p>
          We email you about your account, such as sign-in links and resets. If you use the
          Marketplace, we may also email you about messages with a business and test drives when an
          alert couldn’t reach you on a device; you can turn these activity emails off in Settings.
          We don’t email you about messages between members.
        </p>
      </LegalSection>

      <LegalSection title="Who we share it with">
        <ul>
          <li>
            Service providers that run Carza for us: Supabase (database, sign-in and file storage),
            Vercel (hosting) and Resend (email). They may use it only to provide their service to
            us.
          </li>
          <li>
            Your browser’s push service (for example Apple, Google or Mozilla), to deliver
            notifications you turned on.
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
            A business you contact on Carza: its team reads your messages and test-drive requests.
          </li>
          <li>
            Other members, for what you choose to send or show them, such as a message or the phone
            number on a car you list.
          </li>
          <li>
            Authorities or others, when the law requires it, or when needed to protect someone’s
            safety or our rights.
          </li>
          <li>
            The National Center for Missing &amp; Exploited Children, if we learn of sexual content
            or exploitation involving a child, as the law requires.
          </li>
          <li>A buyer or successor, if Carza is ever sold or merged, under this policy.</li>
        </ul>
        <p>And anyone, for what is public (see above).</p>
        <p>
          Carza is meant for people in the United States, and your information is stored and
          processed there.
        </p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          We keep your information while your account is open. When you delete content, it is
          removed from Carza right away and from backups over time.
        </p>
        <p>
          When you delete your account, we delete your profile, posts, photos, reels, comments,
          likes, follows, events, RSVPs, garage, reviews, recent searches, saved cars, the cars you
          listed for sale with their photos, your test-drive requests, your push details, the record
          of emails we sent you, your waitlist entry and the records of what you viewed. Messages
          you sent stay in the other person’s conversation, with your name and profile removed. If
          an email to your address bounced, or you reported one of our emails as spam, we keep a
          note of that with the address, so that we don’t write to it again.
        </p>
        <p>
          A business is not deleted with your account. If you are its last owner, it is taken off
          Carza and its records are kept; email <ContactEmail /> to close it. A business you
          contacted keeps, in its own activity record, that you contacted it: your name as it was
          then, and the car.
        </p>
        <p>
          Read notifications are deleted after 90 days. Records of who viewed a car are deleted once
          they are more than two days old. Records of which sellers’ phone numbers you looked up are
          needed only for that day and are cleared out over time. If we suspend an account, we keep
          a note of why, which only Carza’s moderators can read, and delete it when the suspension
          is lifted or the account is deleted. We keep reports, and may keep limited records longer,
          to deal with repeat abuse, resolve disputes or meet legal obligations. A post, reel or
          event that Carza takes down is removed from public view, and its photos and video are kept
          privately for a limited time in case they are needed for safety or legal reasons. Hosting
          logs are kept by our providers for a short period.
        </p>
      </LegalSection>

      <LegalSection title="Your choices and rights">
        <ul>
          <li>Edit your profile and delete your posts, reels, comments and events at any time.</li>
          <li>
            Block people so neither of you sees the other’s posts, reels and events, and neither can
            message, follow or reply to the other. A block doesn’t hide anything from Carza’s
            moderators, who review reports.
          </li>
          <li>Turn push notifications on or off in Settings or in your browser.</li>
          <li>Turn activity emails off in Settings.</li>
          <li>
            Download a copy of the information in your account (your profile, content, messages,
            garage and collections, Marketplace activity, reviews and recent searches, among
            others), or delete your account, from Settings at any time. For a copy of anything else
            we hold about you, email <ContactEmail />.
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

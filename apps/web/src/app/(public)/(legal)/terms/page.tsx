import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactBlock, ContactEmail } from '@/components/legal/contact';
import { LEGAL_ENTITY, LEGAL_STATE } from '@/components/legal/legal';
import { LegalPage, LegalSection } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'The agreement between you and Carza.',
};

const link = 'font-semibold underline underline-offset-4';

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      current="/terms"
      intro={`These Terms of Service are a contract between you and ${LEGAL_ENTITY}, a ${LEGAL_STATE} limited liability company (“Carza”, “we”, “us”). They cover the Carza website, apps and services. By creating an account or using Carza, you agree to these terms, our Community Guidelines and our Privacy Policy. If you don’t agree, don’t use Carza.`}
    >
      <LegalSection title="1. Carza is in early development">
        <p>
          Carza is new and still being built. Features may change, break or be removed without
          notice, the service may be unavailable at times, and content may be lost. Keep your own
          copies of anything that matters to you. Section 18 (Disclaimers) and Section 19 (Limit of
          liability) apply with this in mind.
        </p>
      </LegalSection>

      <LegalSection title="2. Who can use Carza">
        <p>
          You must be at least 18 years old to create an account or use Carza. By using Carza you
          confirm that you are 18 or older, that you can form a binding contract, and that no law
          stops you from using Carza. We close accounts we believe belong to anyone under 18.
        </p>
        <p>
          Carza is meant for people in the United States. You may have only one personal account.
          You must not use Carza if we have previously removed you.
        </p>
      </LegalSection>

      <LegalSection title="3. Your account">
        <p>
          Give accurate information and keep your sign-in details secure. You are responsible for
          everything that happens on your account. Tell us right away at <ContactEmail /> if you
          think someone else has used it.
        </p>
      </LegalSection>

      <LegalSection title="4. Your content">
        <p>
          You own the posts, photos, videos, comments, messages, garage entries, events and reviews
          you share (“your content”). You give Carza a worldwide, non-exclusive, royalty-free
          license to host, store, display, reproduce, resize, adapt (for example, to create
          thumbnails) and distribute your content in order to operate, show and promote Carza,
          including in link previews. This license ends when you delete the content or your account,
          except for copies kept for a limited time in backups, content others have already shared
          or replied to, and copies we must keep by law or for a safety investigation.
        </p>
        <p>
          You confirm you have the rights needed to share your content and to grant this license,
          including permission from anyone who can be identified in it. Your content must follow our{' '}
          <Link href="/guidelines" className={link}>
            Community Guidelines
          </Link>
          . If you send us feedback or ideas, we may use them without owing you anything.
        </p>
      </LegalSection>

      <LegalSection title="5. Messages">
        <p>
          Direct messages are private between the people in the conversation, but they are not
          end-to-end encrypted. A conversation with a business is read by that business’s team on
          Carza. We may review a message when someone reports it, to investigate abuse, or when the
          law requires. Don’t use messages to spam, harass or scam anyone.
        </p>
      </LegalSection>

      <LegalSection title="6. Events and meeting people">
        <p>
          Anyone can host an event on Carza. Carza does not organize, run, supervise, inspect or
          insure events, and is not a party to anything between hosts, attendees or other users.
          Hosts are solely responsible for their events, including permission to use the venue,
          permits, insurance, safety and following the law.
        </p>
        <p>
          You attend events and meet other users at your own risk. Driving, car events and meetups
          involve risks, including injury and damage to people and property. You are responsible for
          your own conduct and safety, and for your vehicle. Meet in public places and use your
          judgment.
        </p>
        <p>
          Street racing, takeovers, sideshows, burnouts on public roads, and any event that breaks
          traffic laws are prohibited and will be removed.
        </p>
      </LegalSection>

      <LegalSection title="7. Garage, parts and vehicle information">
        <p>
          Vehicle details, part suggestions and fitment matches on Carza are provided for
          convenience, may be incomplete or wrong, and are not professional advice. Always confirm
          fitment with the seller or a qualified mechanic before you buy or install anything. You
          are responsible for any modification to your vehicle and for making sure it is legal where
          you drive, including emissions, safety and inspection rules.
        </p>
        <p>
          Carza does not sell parts. Products marked “Sold by Carza” are shown ahead of their sale
          and can’t be bought on Carza yet. An approved parts business may show its own price and a
          link to its own website; you buy from it there. Links to other stores and websites are
          provided as a convenience. We don’t control those sites and aren’t responsible for their
          products, prices, content or policies. Purchases you make there are between you and the
          seller.
        </p>
        <p>
          Reviews of parts are members’ own opinions. Carza doesn’t check them, change their stars,
          or write, buy or reward them. Review only a part you know first-hand, never one your own
          business sells, and don’t offer or accept anything for a review. We may remove reviews
          that break these terms. Car makers’ names and logos belong to their owners; Carza shows
          them only to name the makes.
        </p>
      </LegalSection>

      <LegalSection title="8. The Marketplace">
        <p>
          The Marketplace shows cars listed by dealerships and by members. Carza is not the seller,
          a dealer, a broker or a party to any sale. We do not own, hold, inspect or test the cars,
          and we do not check a listing’s details, price, history, title or mileage. A sale, its
          payment and its paperwork are between the buyer and the seller. Check the car, its history
          and its title yourself before you pay.
        </p>
        <p>
          Test drives are arranged with the dealership. You take them at your own risk and under the
          dealership’s rules.
        </p>
        <p>
          Price comparisons (such as “our estimated market value” and price ratings) and monthly
          payment estimates are estimates based on other listings and assumed loan terms. They are
          not an appraisal and not an offer of credit.
        </p>
      </LegalSection>

      <LegalSection title="9. Selling your own car">
        <p>If you list a car for sale on Carza, you agree that:</p>
        <ul>
          <li>you own the car or have the right to sell it;</li>
          <li>
            you describe it truthfully, including its mileage, title status, damage and any liens;
          </li>
          <li>you use only photos you have the right to use;</li>
          <li>
            you follow the law, including the limits many states put on how many vehicles a person
            may sell without a dealer license (Utah, for example, asks for one if you offer three or
            more vehicles within 12 months that you have owned for less than a year); and
          </li>
          <li>you don’t list cars for someone else as a business.</li>
        </ul>
        <p>
          If you add a phone number to a listing, it is shown to signed-in members while the car is
          on sale. We may remove any listing.
        </p>
      </LegalSection>

      <LegalSection title="10. Business accounts">
        <p>
          If you apply for, or act for, a dealership, service shop or parts business on Carza, you
          confirm that you are authorized to, and you agree that the business:
        </p>
        <ul>
          <li>holds the licenses the law requires for what it does;</li>
          <li>
            keeps its listings, prices and claims truthful, with the disclosures its laws require;
          </li>
          <li>has the rights to the photos, logos and text it uploads;</li>
          <li>uses members’ information only to answer them; and</li>
          <li>is responsible for its team’s accounts and what they do on Carza.</li>
        </ul>
        <p>We may suspend or remove a business at any time.</p>
      </LegalSection>

      <LegalSection title="11. Badges and approved businesses">
        <p>
          Carza gives the blue badge on a profile picture at its own discretion. It is not an
          identity, background or credit check, and it is not a guarantee about a person or a car.
        </p>
        <p>
          We review a business’s application before we list it. That review is limited. It is not a
          guarantee of the business’s license, cars, parts, prices or work.
        </p>
      </LegalSection>

      <LegalSection title="12. Coastal Drive">
        <p>
          Coastal Drive is a game for fun. We may remove any score or player from its Top 10. There
          are no prizes.
        </p>
      </LegalSection>

      <LegalSection title="13. Things you must not do">
        <ul>
          <li>Break the law, or help someone else break it.</li>
          <li>Harass, threaten, stalk, impersonate or scam people.</li>
          <li>Post someone else’s private information, such as a home address.</li>
          <li>
            Post spam, or use bots, scrapers or other automation, or collect other users’
            information, without our written permission.
          </li>
          <li>
            Get around our security, rate limits, blocks or moderation, or access accounts or data
            that aren’t yours.
          </li>
          <li>Upload viruses or anything designed to harm Carza or its users.</li>
          <li>Copy, sell or resell Carza or any part of it.</li>
        </ul>
      </LegalSection>

      <LegalSection title="14. Moderation">
        <p>
          We may remove or limit any content, and suspend or close any account, if we believe it
          breaks these terms or our guidelines, puts people at risk, or exposes Carza to legal
          liability. We are not required to host any particular content, and we are not responsible
          for content posted by users. You can report content or people with the Report option in
          the app.
        </p>
        <p>
          If we suspend your account, you are signed out everywhere and can’t sign in, and your
          profile, posts, comments, reels, events, reviews and cars for sale are hidden from
          everyone but Carza. They aren’t deleted: if we lift the suspension, they come back. If you
          think we made a mistake, write to <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection title="15. Copyright">
        <p>
          We respond to notices of copyright infringement under the Digital Millennium Copyright
          Act. To report content that you believe infringes your copyright, send our copyright agent
          a written notice that includes:
        </p>
        <ul>
          <li>your physical or electronic signature;</li>
          <li>a description of the copyrighted work;</li>
          <li>the link to the content on Carza that you claim infringes it;</li>
          <li>your name, address, phone number and email address;</li>
          <li>
            a statement that you have a good-faith belief that the use is not authorized by the
            copyright owner, its agent or the law; and
          </li>
          <li>
            a statement, under penalty of perjury, that the information in your notice is accurate
            and that you are the copyright owner or authorized to act for the owner.
          </li>
        </ul>
        <p>Copyright agent:</p>
        <ContactBlock />
        <p>
          If your content was removed and you believe that was a mistake, you may send a counter
          notice to the same agent as described in 17 U.S.C. § 512(g). We close the accounts of
          repeat infringers. You can also use the Report option in the app to tell us about content
          you believe infringes your copyright, but a report is not a notice under the Digital
          Millennium Copyright Act.
        </p>
      </LegalSection>

      <LegalSection title="16. Carza’s rights">
        <p>
          Carza, including its name, logo, design and software, belongs to {LEGAL_ENTITY} and is
          protected by law. We give you a personal, non-exclusive, non-transferable, revocable
          license to use Carza as these terms allow. All rights not granted are reserved.
        </p>
      </LegalSection>

      <LegalSection title="17. Ending your use">
        <p>
          You can stop using Carza and delete your account at any time in Settings. We may suspend
          or end your access at any time if you break these terms, if required by law, or if we stop
          offering Carza. Sections that by their nature should continue (including 4, 7 through 11,
          and 15 through 23) survive after your account ends.
        </p>
      </LegalSection>

      <LegalSection title="18. Disclaimers">
        <p>
          CARZA IS PROVIDED “AS IS” AND “AS AVAILABLE”. TO THE FULLEST EXTENT THE LAW ALLOWS, WE
          DISCLAIM ALL WARRANTIES, EXPRESS OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY,
          FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. WE DO NOT PROMISE THAT CARZA
          WILL BE ACCURATE, UNINTERRUPTED, SECURE OR ERROR-FREE, OR THAT CONTENT WILL BE SAVED. WE
          ARE NOT RESPONSIBLE FOR THE CONTENT OR CONDUCT OF ANY USER, AT EVENTS OR ANYWHERE ELSE, OR
          FOR ANY VEHICLE, PART, MODIFICATION, SALE BETWEEN USERS, TEST DRIVE, BUSINESS ON CARZA,
          REVIEW, ESTIMATE OR THIRD-PARTY SITE.
        </p>
      </LegalSection>

      <LegalSection title="19. Limit of liability">
        <p>
          TO THE FULLEST EXTENT THE LAW ALLOWS, {LEGAL_ENTITY.toUpperCase()} AND ITS OWNERS,
          MEMBERS, EMPLOYEES AND CONTRACTORS WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL,
          SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, DATA, USE OR
          GOODWILL, ARISING FROM OR RELATED TO CARZA, EVEN IF WE WERE TOLD THEY WERE POSSIBLE. OUR
          TOTAL LIABILITY FOR ALL CLAIMS ARISING FROM OR RELATED TO CARZA IS LIMITED TO THE GREATER
          OF US$100 OR THE AMOUNT YOU PAID US IN THE 12 MONTHS BEFORE THE CLAIM. Some places don’t
          allow these limits, so some of them may not apply to you.
        </p>
      </LegalSection>

      <LegalSection title="20. Indemnity">
        <p>
          You agree to defend, indemnify and hold harmless {LEGAL_ENTITY} and its owners, members,
          employees and contractors from any claims, losses and costs (including reasonable
          attorneys’ fees) arising from your content, your use of Carza, events you host or attend,
          or your breach of these terms or the law.
        </p>
      </LegalSection>

      <LegalSection title="21. Disputes">
        <p>
          <strong>Talk to us first.</strong> Before filing any claim against Carza, you agree to
          email a description of the dispute to <ContactEmail /> and to try to resolve it with us
          informally for at least 60 days.
        </p>
        <p>
          <strong>Time limit.</strong> Any claim arising from or related to these terms or Carza
          must be filed within one year after it arose. After that, the claim is permanently barred.
        </p>
        <p>
          <strong>Law and courts.</strong> These terms are governed by the laws of the State of{' '}
          {LEGAL_STATE}, without regard to its conflict-of-law rules. Any dispute must be brought
          only in the state or federal courts located in {LEGAL_STATE}, and you and Carza consent to
          their jurisdiction. Either of us may bring a qualifying claim in small claims court
          instead.
        </p>
      </LegalSection>

      <LegalSection title="22. Changes to these terms">
        <p>
          We may update these terms. The date at the top shows the latest version. If a change is
          significant, we will tell you in the app or by email before it takes effect. If you keep
          using Carza after the change takes effect, you accept the new terms. If you don’t agree,
          stop using Carza and delete your account.
        </p>
      </LegalSection>

      <LegalSection title="23. General">
        <p>
          These terms, together with the Community Guidelines and Privacy Policy, are the entire
          agreement between you and Carza about Carza. If any part is found unenforceable, that part
          is limited as little as needed and the rest stays in effect. If we don’t enforce a
          provision, that isn’t a waiver. You may not transfer these terms; we may transfer them in
          a merger, acquisition or sale of assets. We may send you notices by email or in the app.
        </p>
      </LegalSection>

      <LegalSection title="24. Contact">
        <ContactBlock />
      </LegalSection>
    </LegalPage>
  );
}

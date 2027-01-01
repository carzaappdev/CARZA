import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Community Guidelines',
  description: 'How to be a good member of the Carza community.',
};

export default function GuidelinesPage() {
  return (
    <LegalPage
      title="Community Guidelines"
      current="/guidelines"
      intro="Carza is for adults who love cars to share their builds, find meets, and help each other out. These guidelines keep it friendly and safe. They are part of our Terms of Service. Break them and we may remove your content, or suspend or close your account."
    >
      <LegalSection title="Adults only">
        <ul>
          <li>You must be 18 or older to use Carza.</li>
          <li>Don’t post photos or videos that focus on minors, and never sexualize anyone.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Be a good neighbor">
        <ul>
          <li>Respect people, even when you disagree about their build.</li>
          <li>No harassment, bullying, threats, or hate based on who someone is.</li>
          <li>Don’t pretend to be someone else, or a business you don’t represent.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Keep it safe and legal">
        <ul>
          <li>
            No street racing, takeovers, sideshows, or reckless driving on public roads, and no
            content that promotes them.
          </li>
          <li>No drinking and driving, and no events that encourage it.</li>
          <li>No stolen cars or parts, or help taking them.</li>
          <li>No weapons, drugs, or anything else illegal.</li>
          <li>Track days and closed-course events are welcome.</li>
          <li>
            Share build advice honestly, and don’t promote illegal modifications such as defeating
            emissions or safety equipment.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Messages and meeting up">
        <ul>
          <li>
            Only message people about things they’d want to hear from you. Take no for an answer.
          </li>
          <li>No unsolicited sexual messages or images, and no pressuring anyone to meet.</li>
          <li>
            Meeting someone from Carza? Pick a public place, tell a friend, and trust your gut.
          </li>
          <li>Never send money or share passwords or codes with someone you met on Carza.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Host great events">
        <ul>
          <li>Only host at places where you have permission to gather.</li>
          <li>Give an accurate time, place and description, and cancel if plans change.</li>
          <li>Leave the spot cleaner than you found it.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Buying and selling">
        <ul>
          <li>List cars honestly: real mileage, title status, damage and price.</li>
          <li>No stolen cars, altered VINs or rolled-back odometers.</li>
          <li>Don’t deal cars without the license the law requires.</li>
          <li>Use your own photos of the car you’re selling.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Honest reviews">
        <p>
          Review parts you’ve actually used, and say what you really think. Don’t review a part your
          own business sells, and never offer or accept anything for a review. Reviews that read
          like ads, attacks or spam come down.
        </p>
      </LegalSection>

      <LegalSection title="Share what’s yours">
        <ul>
          <li>Post photos and videos you took or have the right to share.</li>
          <li>Posts and reels, and any music in them, must be yours to share.</li>
          <li>Blur or crop license plates and faces if people didn’t agree to be in your shot.</li>
          <li>Never post someone’s home address or other private information.</li>
        </ul>
      </LegalSection>

      <LegalSection title="No spam or scams">
        <ul>
          <li>No fake engagement, repeated posts, or misleading links.</li>
          <li>No scams, fake giveaways, or asking people for money or passwords.</li>
          <li>No nudity or sexual content.</li>
        </ul>
      </LegalSection>

      <LegalSection title="See something? Report it">
        <p>
          Use Report on any post, reel, event, message or profile. Reports are private, and our team
          reviews them. You can also block anyone so neither of you sees the other. If someone is in
          danger, call 911 first.
        </p>
        <p>
          If an intimate image of you was shared without your consent,{' '}
          <Link
            href="/image-removal"
            className="text-foreground font-semibold underline underline-offset-4"
          >
            ask us to take it down
          </Link>
          . You don’t need an account.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

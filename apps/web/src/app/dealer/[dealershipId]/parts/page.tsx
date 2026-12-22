import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPartsShop } from '@carza/db';
import { PART_CATEGORY_LABELS, meetsDealerRole } from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { ApplicationFacts } from '@/components/dealer/application-status';
import { PartsShopForm } from '@/components/dealer/parts-shop-form';
import { PauseShopButton } from '@/components/dealer/pause-shop-button';
import { DealerHeader, SectionTitle, backTo, dealerButton } from '@/components/dealer/ui';
import { requirePartsMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Shop Page' };

/**
 * An approved parts business's shop page: whether it is showing, and what it says. The owner and
 * admins edit it and can pause it; staff see it as it is (and set prices, on the Prices screen). The
 * database applies the same rule to every change, and records each one.
 */
export default async function PartsShopSettingsPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role, tools } = await requirePartsMember(dealershipId);
  const shop = await getPartsShop(await createClient(), dealership.id);
  if (!shop) notFound();
  const manages = meetsDealerRole(role, 'admin');
  const place = `${shop.city}, ${shop.region}`;
  const sells = shop.categories.map((c) => PART_CATEGORY_LABELS[c]).join(', ');

  return (
    <>
      <DealerHeader
        title="Shop Page"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
        tools={tools}
      />

      <section className="flex flex-col gap-3">
        <SectionTitle
          title={shop.paused ? 'Paused' : 'Live in Parts'}
          action={
            shop.paused ? null : (
              <Link href={`/parts/shop/${shop.slug}` as Route} className={dealerButton('text')}>
                View Shop Page
              </Link>
            )
          }
        />
        <p className="text-muted-foreground max-w-2xl text-sm">
          {shop.paused
            ? 'Your shop page and your prices are hidden from members. Nothing is lost while it is paused: put it back whenever you like.'
            : 'Members can open your shop page, and your prices show on the parts you have priced, each with a link to that part on your website.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/dealer/${dealership.id}/parts/prices` as Route} className={dealerButton()}>
            Manage Prices
          </Link>
          {manages ? (
            <PauseShopButton kind="parts" dealershipId={dealership.id} paused={shop.paused} />
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <SectionTitle title="What Members See" />
        {manages ? (
          <>
            <PartsShopForm
              dealershipId={dealership.id}
              initial={{
                name: shop.name,
                categories: shop.categories,
                description: shop.description ?? '',
                phone: shop.phone ?? '',
                postalCode: shop.postal_code,
              }}
              place={place}
            />
            <AccessNote className="max-w-2xl">
              Your logo, cover image and website are in{' '}
              <Link
                href={`/dealer/${dealership.id}/settings` as Route}
                className="font-semibold underline underline-offset-4"
              >
                Settings
              </Link>
              . Every price links to your website, so a new address hides your prices until CARZA
              has checked it.
            </AccessNote>
          </>
        ) : (
          <div className="bg-card max-w-2xl rounded-[14px] border px-4 py-1">
            <ApplicationFacts
              facts={[
                ['Shop name', shop.name],
                ['Sells', sells],
                ['About', shop.description],
                ['Based in', `${place} ${shop.postal_code}`],
                ['Phone', shop.phone ?? 'Not shown'],
              ]}
            />
            <p className="text-muted-foreground border-t py-3 text-xs">
              Only the shop’s owner and admins can change the shop page.
            </p>
          </div>
        )}
      </section>
    </>
  );
}

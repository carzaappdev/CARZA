import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeftIcon } from 'lucide-react';
import { SERVICE_CATEGORIES } from '@carza/shared';
import { ZipPicker } from '@/components/events/zip-picker';
import { ShopResults, UnknownZip, type ShopListParams } from '@/components/services/shop-results';
import { nearWhere, type NearParams } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

type Props = {
  params: Promise<{ service: string }>;
  searchParams: Promise<NearParams & ShopListParams>;
};

const find = (slug: string) => SERVICE_CATEGORIES.find((s) => s.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: find((await params).service)?.title ?? 'Services' };
}

/** Shops for one kind of service (full experience only; see lib/stage). */
export default async function ServiceResultsPage({ params, searchParams }: Props) {
  const service = find((await params).service);
  if (!service) notFound();
  const query = await searchParams;
  const here = `/parts/services/${service.slug}`;
  const viewer = await getViewer();
  const where = await nearWhere(await createClient(), query, viewer?.id ?? null);
  const place = where.query().toString();

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <Link
        href={`/parts/services${place && `?${place}`}` as Route}
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Services
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{service.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{service.subtitle}</p>
      </div>
      <UnknownZip where={where} />
      <ShopResults path={here} where={where} params={query} category={service.slug}>
        <ZipPicker
          label={where.near ? `Near ${where.near}` : 'Everywhere · set your ZIP'}
          zip={where.zip}
          path={here}
        />
      </ShopResults>
    </div>
  );
}

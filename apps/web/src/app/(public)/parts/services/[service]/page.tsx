import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeftIcon, MapPinIcon } from 'lucide-react';
import { SERVICE_CATEGORIES } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';

type Props = { params: Promise<{ service: string }> };

const find = (slug: string) => SERVICE_CATEGORIES.find((s) => s.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: find((await params).service)?.title ?? 'Services' };
}

/**
 * Provider results for one kind of service (full experience only; see lib/stage). No provider directory
 * is connected yet, so this says so instead of listing anyone.
 */
export default async function ServiceResultsPage({ params }: Props) {
  const service = find((await params).service);
  if (!service) notFound();
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <Link
        href="/parts/services"
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Services
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{service.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{service.subtitle}</p>
      </div>
      <EmptyState
        Icon={MapPinIcon}
        title="No providers listed yet"
        body="Carza doesn’t have service providers to show here yet. When shops join, the ones near you will appear on this screen."
      />
    </div>
  );
}

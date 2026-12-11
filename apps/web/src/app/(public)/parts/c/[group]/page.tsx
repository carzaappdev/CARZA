import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PART_GROUPS } from '@carza/shared';
import { PartsResults } from '@/components/parts/results';

type Props = {
  params: Promise<{ group: string }>;
  searchParams: Promise<{ car?: string | string[] }>;
};

const find = (slug: string) => PART_GROUPS.find((g) => g.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: find((await params).group)?.title ?? 'Parts' };
}

/** One parts category's results (full experience only; see lib/stage). */
export default async function PartsCategoryPage({ params, searchParams }: Props) {
  const group = find((await params).group);
  if (!group) notFound();
  return (
    <PartsResults
      path={`/parts/c/${group.slug}`}
      title={group.title}
      categories={group.categories}
      pick={(await searchParams).car}
    />
  );
}

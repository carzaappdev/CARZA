import type { Metadata, Route } from 'next';
import {
  CircleDotIcon,
  HammerIcon,
  PaintRollerIcon,
  SparklesIcon,
  TruckIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';
import { SERVICE_CATEGORIES, type ServiceCategory } from '@carza/shared';
import { CategoryTile } from '@/components/parts/category-tile';

export const metadata: Metadata = { title: 'Services' };

const ICONS: Record<ServiceCategory['slug'], LucideIcon> = {
  mechanics: WrenchIcon,
  'auto-body': HammerIcon,
  detailing: SparklesIcon,
  'tires-wheels': CircleDotIcon,
  'tint-wraps': PaintRollerIcon,
  towing: TruckIcon,
};

/** Services, a section of Marketplace (full experience only; see lib/stage). */
export default function ServicesPage() {
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <h1 className="sr-only">Services</h1>
      <h2 className="font-display text-2xl font-bold tracking-tight">Find the right service.</h2>
      <ul className="grid grid-cols-2 gap-3">
        {SERVICE_CATEGORIES.map((service) => (
          <li key={service.slug}>
            <CategoryTile
              href={`/parts/services/${service.slug}` as Route}
              Icon={ICONS[service.slug]}
              title={service.title}
              subtitle={service.subtitle}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

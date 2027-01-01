import type { Route } from 'next';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import { SERVICE_CATEGORIES, type ServiceCategorySlug } from '@carza/shared';
import { cn } from '@/lib/utils';
import detailingDark from './art/dark/auto-detailing.png';
import repairDark from './art/dark/auto-repair.png';
import bodyDark from './art/dark/body-paint.png';
import tintDark from './art/dark/tint-wraps.png';
import tiresDark from './art/dark/tires-wheels.png';
import towingDark from './art/dark/towing-roadside.png';
import detailingLight from './art/light/auto-detailing.png';
import repairLight from './art/light/auto-repair.png';
import bodyLight from './art/light/body-paint.png';
import tintLight from './art/light/tint-wraps.png';
import tiresLight from './art/light/tires-wheels.png';
import towingLight from './art/light/towing-roadside.png';

/** Each service's picture on the light page and on the dark one, as Mahdy's package supplies them. */
const ART: Record<ServiceCategorySlug, { light: StaticImageData; dark: StaticImageData }> = {
  mechanics: { light: repairLight, dark: repairDark },
  'auto-body': { light: bodyLight, dark: bodyDark },
  detailing: { light: detailingLight, dark: detailingDark },
  'tires-wheels': { light: tiresLight, dark: tiresDark },
  'tint-wraps': { light: tintLight, dark: tintDark },
  towing: { light: towingLight, dark: towingDark },
};

/**
 * The six kinds of service: a picture over its name, two to a row, each opening its own list of shops.
 * The pictures are drawn on their tile's grey, so these two greys are the pictures' and not the theme's;
 * the mask melts what is left of a picture's edge into the tile. `place` is the place picked on this
 * screen, as a link holds it ("zip=78701"): the list starts from it too.
 */
export function ServiceTiles({ place }: { place: string }) {
  return (
    <ul className="grid grid-cols-2 gap-1.5 @max-[17.5rem]:grid-cols-1">
      {SERVICE_CATEGORIES.map(({ slug, title }) => (
        <li key={slug}>
          <Link
            href={`/parts/services/${slug}${place && `?${place}`}` as Route}
            className="focus-visible:ring-ring/50 flex h-full flex-col items-center justify-center gap-1.5 rounded-[19px] bg-[#f5f5f5] px-[5px] pt-[7px] pb-3.5 transition-[scale,filter] duration-[120ms] outline-none select-none [-webkit-tap-highlight-color:transparent] hover:brightness-[.965] focus-visible:ring-[3px] active:scale-[.978] motion-reduce:active:scale-100 dark:bg-[#101010] dark:hover:brightness-[1.17] @max-[338px]:rounded-2xl"
          >
            {(['light', 'dark'] as const).map((page) => (
              // Shown as it is: the file is already the size the tile needs. The other page's picture is
              // never loaded.
              <Image
                key={page}
                src={ART[slug][page]}
                alt=""
                unoptimized
                draggable={false}
                className={cn(
                  'h-auto w-[81%] max-w-[173px] mask-x-from-94% mask-t-from-95% mask-b-from-96%',
                  page === 'light' ? 'dark:hidden' : 'hidden dark:block',
                )}
              />
            ))}
            <span className="max-w-full text-center text-[.91rem] leading-tight font-[720] tracking-[-.019em] text-balance wrap-anywhere @max-[338px]:text-[.835rem]">
              {title}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

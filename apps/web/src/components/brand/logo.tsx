import Image from 'next/image';
import Link from 'next/link';
import { Wordmark } from './wordmark';

type Tone = 'light' | 'dark';

// The Carza mark is wide (≈3.1:1). `tone` is the BACKGROUND it sits on: dark → white mark.
const MARK = { width: 1409, height: 455 } as const;

export function CarzaMark({
  tone = 'dark',
  className = 'h-10 w-auto',
  sizes = '180px',
  loading = 'eager',
}: {
  tone?: Tone;
  className?: string;
  /** Rendered width, so the optimizer sends a small file instead of the 1409px original. */
  sizes?: string;
  loading?: 'eager' | 'lazy';
}) {
  return (
    <Image
      src={tone === 'dark' ? '/brand/carza-mark-white.png' : '/brand/carza-mark-black.png'}
      alt=""
      width={MARK.width}
      height={MARK.height}
      sizes={sizes}
      loading={loading}
      className={className}
    />
  );
}

/** Mark + the CARZA logo, linking home. `auto` follows the light/dark theme. */
export function CarzaLogo({
  tone = 'auto',
  size = 'md',
  compact = false,
}: {
  tone?: Tone | 'auto';
  size?: 'sm' | 'md' | 'lg';
  /** Drop the name on phones (the signed-in header needs the room for its buttons). */
  compact?: boolean;
}) {
  const mark = { sm: 'h-6 w-auto', md: 'h-8 w-auto', lg: 'h-14 w-auto' }[size];
  // The small (header) size drops the name on the narrowest phones to make room for the icons.
  const word = { sm: 'h-4', md: 'h-[1.125rem]', lg: 'h-8' }[size];
  const narrow = size === 'sm' ? (compact ? 'max-sm:hidden' : 'max-[379px]:hidden') : '';
  return (
    <Link href="/" aria-label="Carza home" className="inline-flex items-center gap-3">
      {tone === 'auto' ? (
        <>
          <CarzaMark tone="light" className={`${mark} dark:hidden`} />
          <CarzaMark tone="dark" className={`${mark} hidden dark:block`} />
        </>
      ) : (
        <CarzaMark tone={tone} className={mark} />
      )}
      <Wordmark
        tone={tone}
        size={word}
        className={narrow}
        sizes={size === 'lg' ? '180px' : '110px'}
      />
    </Link>
  );
}

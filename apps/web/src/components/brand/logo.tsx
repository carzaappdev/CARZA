import Image from 'next/image';
import Link from 'next/link';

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

/** Mark + "CARZA" wordmark, linking home. `auto` follows the light/dark theme. */
export function CarzaLogo({
  tone = 'auto',
  size = 'md',
  compact = false,
}: {
  tone?: Tone | 'auto';
  size?: 'sm' | 'md' | 'lg';
  /** Drop the wordmark on phones (the signed-in header needs the room for its buttons). */
  compact?: boolean;
}) {
  const mark = { sm: 'h-6 w-auto', md: 'h-8 w-auto', lg: 'h-14 w-auto' }[size];
  // The small (header) size drops the wordmark on the narrowest phones to make room for the icons.
  const word = {
    sm: compact ? 'text-lg max-sm:hidden' : 'text-lg max-[379px]:hidden',
    md: 'text-xl',
    lg: 'text-4xl',
  }[size];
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
      <span
        className={`font-display font-extrabold tracking-[0.28em] ${word} ${tone === 'dark' ? 'text-white' : 'text-foreground'}`}
      >
        CARZA
      </span>
    </Link>
  );
}

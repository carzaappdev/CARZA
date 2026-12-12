import Image from 'next/image';

/** The BACKGROUND the logo sits on. `auto` follows the light/dark theme. */
type Tone = 'light' | 'dark' | 'auto';

// The official CARZA logo, exactly as supplied (734 × 132, transparent): black for light
// backgrounds, white for dark ones. Wherever the name is shown as a logo or a header it is this
// file, never the name set in type (Mahdy, 2026-12-12).
const LOGO = { width: 734, height: 132 } as const;
const FILE = { light: '/brand/carza-logo-black.png', dark: '/brand/carza-logo-white.png' } as const;

/**
 * The CARZA logo. Size it with a height class (the width follows), and say in `sizes` how wide that
 * comes out, so the optimizer sends a small file.
 */
export function Wordmark({
  as: Tag = 'span',
  tone = 'auto',
  className = 'h-5',
  sizes = '128px',
}: {
  as?: 'span' | 'h1';
  tone?: Tone;
  className?: string;
  sizes?: string;
}) {
  const logo = (on: 'light' | 'dark', show = '') => (
    <Image
      src={FILE[on]}
      alt="Carza"
      width={LOGO.width}
      height={LOGO.height}
      sizes={sizes}
      loading="eager"
      draggable={false}
      className={`h-full w-auto select-none ${show}`}
    />
  );
  return (
    <Tag className={`inline-flex shrink-0 ${className}`}>
      {tone === 'auto' ? (
        <>
          {logo('light', 'dark:hidden')}
          {logo('dark', 'hidden dark:block')}
        </>
      ) : (
        logo(tone)
      )}
    </Tag>
  );
}

import Image from 'next/image';

/** The BACKGROUND the logo sits on. `auto` follows the light/dark theme. */
type Tone = 'light' | 'dark' | 'auto';

// The official CARZA logo, exactly as supplied (734 × 132, transparent): black for light
// backgrounds, white for dark ones. Wherever the name is shown as a logo or a header it is this
// file, never the name set in type (Mahdy, 2026-12-12).
const LOGO = { width: 734, height: 132 } as const;
const FILE = { light: '/brand/carza-logo-black.png', dark: '/brand/carza-logo-white.png' } as const;
// Where the system forces its own colours (Windows high contrast), a picture keeps its own: give each
// file the background it was made for, so the logo cannot end up black on black.
const PLATE = {
  light: 'forced-colors:bg-white forced-color-adjust-none',
  dark: 'forced-colors:bg-black forced-color-adjust-none',
} as const;

/**
 * The CARZA logo. `size` is its height (the width follows); say in `sizes` how wide that comes out,
 * so the optimizer sends a small file. `className` goes on the box around it. `priority` is for the
 * screens where the logo is the main thing on show; with `tone="auto"` it marks both files, because
 * the server cannot tell which theme the screen is in.
 */
export function Wordmark({
  as: Tag = 'span',
  tone = 'auto',
  size = 'h-5',
  sizes = '128px',
  className = '',
  priority = false,
}: {
  as?: 'span' | 'h1';
  tone?: Tone;
  size?: string;
  sizes?: string;
  className?: string;
  priority?: boolean;
}) {
  // The height sits on the picture itself, with nothing depending on the box: the plainest layout
  // there is, and the one every browser agrees on. `max-w-none`: a box that is too narrow may not
  // squeeze the logo out of its proportions.
  const logo = (on: 'light' | 'dark', show = '') => (
    <Image
      src={FILE[on]}
      alt="Carza"
      width={LOGO.width}
      height={LOGO.height}
      sizes={sizes}
      loading="eager"
      fetchPriority={priority ? 'high' : undefined}
      draggable={false}
      className={`${size} w-auto max-w-none select-none ${PLATE[on]} ${show}`}
    />
  );
  return (
    <Tag className={`inline-block shrink-0 ${className}`}>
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

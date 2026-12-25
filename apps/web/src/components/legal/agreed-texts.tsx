import Link from 'next/link';

/**
 * "the Terms, the Privacy Policy and the Community Guidelines.", each a link: what joining agrees to
 * (LEGAL_VERSION). Every form that joins someone says it with this, so that none leaves one out.
 */
export function AgreedTexts({
  className = 'text-foreground underline underline-offset-4',
}: {
  className?: string;
}) {
  return (
    <>
      the{' '}
      <Link href="/terms" target="_blank" className={className}>
        Terms
      </Link>
      , the{' '}
      <Link href="/privacy" target="_blank" className={className}>
        Privacy Policy
      </Link>{' '}
      and the{' '}
      <Link href="/guidelines" target="_blank" className={className}>
        Community Guidelines
      </Link>
      .
    </>
  );
}

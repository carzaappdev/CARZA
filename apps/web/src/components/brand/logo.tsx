import Link from 'next/link';
import { Wordmark } from './wordmark';

/** The CARZA logo, linking home. It is only ever the word (see Wordmark). */
export function CarzaLogo() {
  return (
    <Link href="/" aria-label="Carza home" className="inline-flex">
      <Wordmark size="h-[1.125rem] max-[359px]:h-4" sizes="110px" />
    </Link>
  );
}

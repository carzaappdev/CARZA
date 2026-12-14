import { LIMITS } from '@carza/shared';

/**
 * Why a member can't add a car right now, if they can't: selling is for members Carza has verified
 * (only Carza gives the badge, so nothing here offers a way to ask for one), five cars at a time.
 */
export function SellerNote({ verified, full }: { verified: boolean; full: boolean }) {
  const note = !verified
    ? 'Selling a car on Carza is for verified members: the ones with Carza’s badge on their profile picture. Carza gives the badge itself.'
    : full
      ? `You have ${LIMITS.privateListingsMax} cars listed, the most at one time. Mark one as sold or remove it to add another.`
      : null;
  return note ? (
    <p role="note" className="bg-muted rounded-xl px-4 py-3 text-sm">
      {note}
    </p>
  ) : null;
}

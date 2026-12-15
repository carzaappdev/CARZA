import { defaultLoanTerms } from '@carza/shared';

// The card estimate's assumptions, read from the same terms the cards use.
const PRICE_CENTS = 1_000_000;
const used = defaultLoanTerms(PRICE_CENTS, false);
const newCar = defaultLoanTerms(PRICE_CENTS, true);
const downPercent = Math.round((used.downPaymentCents / PRICE_CENTS) * 100);

/** Says what the "Est. $X/mo" on car cards assumes. Shown once under a grid of cards. */
export function EstimateNote() {
  return (
    <p className="text-muted-foreground text-xs">
      Monthly estimates assume {downPercent}% down and {used.months} months at {used.aprPercent}%
      APR for a used car or {newCar.aprPercent}% for a new one, before taxes and fees. They are
      estimates, not an offer of credit.
    </p>
  );
}

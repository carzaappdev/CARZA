import type { ListingStatus, SaleSource } from '../constants/enums';

/** One car's numbers, as counted by the database (dealer_listing_stats) plus its sale, if it sold. */
export type CarPerformance = {
  id: string;
  title: string;
  stockNumber: string | null;
  status: ListingStatus;
  views: number;
  views30d: number;
  leads: number;
  testDrives: number;
  offers: number;
  sale: { source: SaleSource; amountCents: number } | null;
};

const sum = (cars: readonly CarPerformance[], pick: (car: CarPerformance) => number) =>
  cars.reduce((total, car) => total + pick(car), 0);

/**
 * A dealership's performance, added up from its cars. Nothing is estimated: a rate with nothing to
 * divide by is null (shown as a dash), not zero.
 */
export function dealerPerformance(cars: readonly CarPerformance[]) {
  // Drafts were never public, so they are no part of what buyers did.
  const listed = cars.filter((car) => car.status !== 'draft');
  const sold = listed.filter((car) => car.sale !== null);
  const views = sum(listed, (c) => c.views);
  const leads = sum(listed, (c) => c.leads);
  const offers = sum(listed, (c) => c.offers);
  const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);
  return {
    views,
    views30d: sum(listed, (c) => c.views30d),
    leads,
    testDrives: sum(listed, (c) => c.testDrives),
    offers,
    listed: listed.length,
    active: listed.filter((c) => c.status === 'active' || c.status === 'pending').length,
    sold: sold.length,
    soldOnCarza: sold.filter((c) => c.sale?.source === 'carza').length,
    soldElsewhere: sold.filter((c) => c.sale?.source === 'elsewhere').length,
    salesValueCents: sum(sold, (c) => c.sale?.amountCents ?? 0),
    /** Inquiries per view. */
    inquiryRate: rate(leads, views),
    /** Offers per view. */
    offerRate: rate(offers, views),
    /** Cars sold out of every car that has been listed. */
    sellThrough: rate(sold.length, listed.length),
  };
}

/** "3.2%", "100%", or "—" when there is nothing to measure yet. */
export function formatRate(rate: number | null): string {
  if (rate === null) return '—';
  const percent = rate * 100;
  return `${percent >= 10 || Number.isInteger(percent) ? Math.round(percent) : percent.toFixed(1)}%`;
}

/**
 * The cars buyers have shown interest in, most viewed first, each with how its views compare with the
 * most-viewed car (for the bar). Cars nobody has touched are counted, not listed.
 */
export function viewsByVehicle(cars: readonly CarPerformance[]) {
  const listed = cars.filter((car) => car.status !== 'draft');
  const seen = listed
    .filter((car) => car.views + car.leads + car.testDrives + car.offers > 0)
    .sort((a, b) => b.views - a.views || b.leads + b.offers - (a.leads + a.offers));
  const most = Math.max(1, ...seen.map((car) => car.views));
  return {
    rows: seen.map((car) => ({ ...car, share: car.views / most })),
    untouched: listed.length - seen.length,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "4 inquiries · 1 test drive · 2 offers", leaving out what hasn't happened. */
export function interestSummary(car: Pick<CarPerformance, 'leads' | 'testDrives' | 'offers'>) {
  return [
    car.leads ? plural(car.leads, 'inquiry', 'inquiries') : null,
    car.testDrives ? plural(car.testDrives, 'test drive', 'test drives') : null,
    car.offers ? plural(car.offers, 'offer', 'offers') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

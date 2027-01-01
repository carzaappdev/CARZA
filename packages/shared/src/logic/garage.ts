/** Categories shared by mods and parts. Matches the `part_category` enum. */
export const PART_CATEGORIES = [
  'tuning',
  'engine',
  'intake_exhaust',
  'suspension',
  'wheels_tires',
  'brakes',
  'exterior',
  'lighting',
  'interior',
  'electronics',
  'care',
] as const;
export type PartCategory = (typeof PART_CATEGORIES)[number];

export const PART_CATEGORY_LABELS: Record<PartCategory, string> = {
  tuning: 'Tuning',
  engine: 'Engine',
  intake_exhaust: 'Intake & exhaust',
  suspension: 'Suspension',
  wheels_tires: 'Wheels & tires',
  brakes: 'Brakes',
  exterior: 'Exterior',
  lighting: 'Lighting',
  interior: 'Interior',
  electronics: 'Electronics',
  care: 'Care & detailing',
};

/**
 * How Parts groups the catalog for browsing: the shelves of the parts store. Each group gathers one or
 * more part categories, so every part in the catalog lands in exactly one group.
 */
export const PART_GROUPS = [
  {
    slug: 'wheels-tires',
    title: 'Wheels & Tires',
    subtitle: 'Wheels, tires and fitment',
    categories: ['wheels_tires'],
  },
  {
    slug: 'performance',
    title: 'Performance',
    subtitle: 'Tuning, engine, exhaust, suspension, brakes',
    categories: ['tuning', 'engine', 'intake_exhaust', 'suspension', 'brakes'],
  },
  {
    slug: 'exterior',
    title: 'Exterior',
    subtitle: 'Body, aero and lighting',
    categories: ['exterior', 'lighting'],
  },
  {
    slug: 'interior',
    title: 'Interior',
    subtitle: 'Seats, trim and protection',
    categories: ['interior'],
  },
  {
    slug: 'maintenance',
    title: 'Maintenance',
    subtitle: 'Care, cleaning and detailing',
    categories: ['care'],
  },
  {
    slug: 'accessories',
    title: 'Accessories',
    subtitle: 'Electronics and add-ons',
    categories: ['electronics'],
  },
] as const satisfies readonly {
  slug: string;
  title: string;
  subtitle: string;
  categories: readonly PartCategory[];
}[];
export type PartGroup = (typeof PART_GROUPS)[number];

/** How a part fits a car: listed for its model, for its make, or for any car. */
export type PartFit = 'model' | 'make' | 'universal';

/** One line of a part's fitment list: a model and its years, a whole make, or (no make) every car. */
export type PartFitment = {
  makeId: number | null;
  modelId: number | null;
  make: string | null;
  model: string | null;
  yearFrom: number | null;
  yearTo: number | null;
};

const FIT_RANK: Record<PartFit, number> = { universal: 1, make: 2, model: 3 };

const fitOf = (line: PartFitment): PartFit =>
  line.modelId !== null ? 'model' : line.makeId !== null ? 'make' : 'universal';

/** A fitment line's years in words, or nothing where it has none. */
function fitmentYears({ yearFrom, yearTo }: PartFitment) {
  if (yearFrom !== null && yearTo !== null) {
    return yearFrom === yearTo ? `${yearFrom}` : `${yearFrom}–${yearTo}`;
  }
  if (yearFrom !== null) return `${yearFrom} and newer`;
  if (yearTo !== null) return `up to ${yearTo}`;
  return '';
}

/**
 * What a part's screen says about the vehicle Parts is looking at, and how specific the match is,
 * from the part's own fitment list. The match is the most specific line that covers the car (its
 * model, then its make, then any car): the rule of `parts_for_car` in the database, for one part.
 * The words are the cards': Carza lists a part for a car, it doesn't check the fit. An any-car line
 * says its years, so the screen never claims more than the list does. Without a vehicle, only a
 * part listed for any car has something to say.
 */
export function partFitLine(
  fitments: readonly PartFitment[],
  car: { makeId: number; modelId: number; year: number; make: string; model: string } | null,
): { fit: PartFit | null; line: string | null } {
  const anyCar = (line: PartFitment) => {
    const years = fitmentYears(line);
    return { fit: 'universal' as const, line: years ? `Fits any car, ${years}` : 'Fits any car' };
  };
  if (!car) {
    const open = fitments.find((line) => line.makeId === null);
    return open ? anyCar(open) : { fit: null, line: null };
  }
  let best: PartFitment | null = null;
  for (const line of fitments) {
    if (line.makeId !== null && line.makeId !== car.makeId) continue;
    if (line.modelId !== null && line.modelId !== car.modelId) continue;
    if (line.yearFrom !== null && car.year < line.yearFrom) continue;
    if (line.yearTo !== null && car.year > line.yearTo) continue;
    if (!best || FIT_RANK[fitOf(line)] > FIT_RANK[fitOf(best)]) best = line;
  }
  const yours = `${car.year} ${car.make} ${car.model}`;
  if (!best) return { fit: null, line: `Not listed for your ${yours}` };
  const fit = fitOf(best);
  if (fit === 'universal') return anyCar(best);
  return {
    fit,
    line: fit === 'model' ? `Listed for your ${yours}` : `Listed for your ${car.make}`,
  };
}

/** A fitment line as a member reads it: "Subaru WRX, 2015–2021", "Any Subaru", "Any car". */
export function fitmentLabel(fitment: PartFitment) {
  const { make, model } = fitment;
  const what = model ? [make, model].filter(Boolean).join(' ') : make ? `Any ${make}` : 'Any car';
  const years = fitmentYears(fitment);
  return years ? `${what}, ${years}` : what;
}

/**
 * The parts store's layout. First what is featured for the chosen car: the parts listed for its model,
 * then for its make, never the ones that fit any car (those would be the same for everybody). Then
 * the whole catalog, each part on the shelf of its group, saying how it fits the car where it does.
 * `catalog` comes best ranked first and keeps that order; `matched` is the car's parts (none without a car).
 */
export function partsStore<P extends { id: number; category: PartCategory }>(
  catalog: readonly P[],
  matched: readonly { id: number; fit: PartFit; installed: boolean }[] = [],
  featuredLimit = 6,
) {
  const fits = new Map(matched.map((m) => [m.id, m]));
  const onShelf = catalog.map((part): P & { fit?: PartFit; installed?: boolean } => {
    const match = fits.get(part.id);
    return match ? { ...part, fit: match.fit, installed: match.installed } : part;
  });
  const listedFor = (fit: PartFit) => onShelf.filter((part) => part.fit === fit);
  return {
    featured: [...listedFor('model'), ...listedFor('make')].slice(0, featuredLimit),
    shelves: PART_GROUPS.map((group) => ({
      group,
      parts: onShelf.filter((part) =>
        (group.categories as readonly PartCategory[]).includes(part.category),
      ),
    })).filter((shelf) => shelf.parts.length > 0),
  };
}

/**
 * The kinds of service a shop is listed under: the same slugs as `service_category` in the database. The
 * search knows them by more words than these (`search_service_shops`): a new name here belongs there too.
 */
export const SERVICE_CATEGORIES = [
  { slug: 'mechanics', title: 'Auto Repair', subtitle: 'Mechanics, repairs and servicing' },
  { slug: 'auto-body', title: 'Body & Paint', subtitle: 'Collision and paint' },
  { slug: 'detailing', title: 'Auto Detailing', subtitle: 'Wash, polish and protection' },
  { slug: 'tires-wheels', title: 'Tires & Wheels', subtitle: 'Mounting, balancing, alignment' },
  { slug: 'tint-wraps', title: 'Tint & Wraps', subtitle: 'Window tint, wraps and film' },
  { slug: 'towing', title: 'Towing & Roadside', subtitle: 'Roadside help and transport' },
] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];
export const serviceTitle = (slug: string) =>
  SERVICE_CATEGORIES.find((s) => s.slug === slug)?.title;

/**
 * The Primary vehicle: the one Parts opens on. It is the car the person chose, as long as it
 * is still in their garage; otherwise their first car; with an empty garage there is none.
 */
export function primaryCar<T extends { id: string }>(garage: T[], chosenId: unknown): T | null {
  return garage.find((car) => car.id === chosenId) ?? garage[0] ?? null;
}

/**
 * Whether a car's photo list respects the limit. `limit` photos at most; a car that already holds more
 * (saved under an earlier, higher limit) may keep or remove them, but not add to them.
 */
export function photosWithinLimit(next: string[], before: string[], limit: number) {
  return next.length <= limit || next.every((path) => before.includes(path));
}

export type CarName = { year: number; make: string; model: string; trimLevel?: string | null };

/** "2019 Mazda MX-5 Miata Club" */
export function carTitle(car: CarName) {
  return [car.year, car.make, car.model, car.trimLevel].filter(Boolean).join(' ');
}

// Model words too generic to stand alone as a tag ("Grand Cherokee" shouldn't pull in #grand).
const GENERIC_WORDS = new Set([
  'grand',
  'model',
  'series',
  'sport',
  'cross',
  'super',
  'duty',
  'prime',
  'electric',
  'hybrid',
  'city',
]);

/**
 * #tags people would use for a car, e.g. Mazda MX-5 Miata → ["mx5miata", "mazdamx5miata", "miata"],
 * Toyota 86 → ["toyota86"]. Only valid tags (see rich-text.ts): a letter first, 2–30 characters.
 */
export function carTags(make: string, model: string) {
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const words = model.split(/\s+/).length > 1 ? model.split(/\s+/).map(squash) : [];
  const tags = [
    squash(model),
    squash(make + model),
    ...words.filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w)),
  ];
  return [...new Set(tags)].filter((t) => /^[a-z][a-z0-9_]{1,29}$/.test(t));
}

/**
 * A shopping search for `query`, on the given car where there is one: it finds other stores' prices
 * for a part Carza doesn't sell.
 */
export function partSearchUrl(car: CarName | null, query: string) {
  const q = car ? `${carTitle(car)} ${query}` : query;
  return `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(q)}`;
}

/** Parts every car wears out or needs (gas or electric), offered as one-tap searches for the exact car. */
export const EVERYDAY_PARTS = [
  'Brake pads',
  'Tires',
  'Wiper blades',
  'Cabin air filter',
  'Headlight bulbs',
  'Floor mats',
  'Car cover',
] as const;

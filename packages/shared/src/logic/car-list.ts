import type {
  BodyStyle,
  Drivetrain,
  FuelType,
  ListingCondition,
  Transmission,
} from '../constants/enums';
import { LIMITS } from '../constants/limits';
import { dealerListingSchema, type DealerListing } from '../schemas/dealer-listing';
import { parseCsv } from './csv';
import { vehicleTitle } from './format';
import { vehicleSearchText } from './vehicle-query';

// A dealership's list of cars, from the spreadsheet or the dealer system it keeps them in: a CSV file
// with one car on each row. Reading it is forgiving about what columns are called and how things are
// written; what a car must have is the Add Vehicle form's own rule (dealerListingSchema).

export type VehicleCatalog = {
  makes: { id: number; name: string }[];
  models: { id: number; make_id: number; name: string }[];
};

type Field = Exclude<keyof DealerListing, 'makeId' | 'modelId'> | 'make' | 'model';

/** Each column Carza reads: its name on screen, and what else it is called, the likeliest first. */
const COLUMNS: Record<Field, { label: string; needed?: true; names: string[] }> = {
  stockNumber: {
    label: 'Stock number',
    needed: true,
    names: ['stocknumber', 'stock', 'stockno', 'stocknum', 'stk', 'stknumber', 'stkno'],
  },
  year: { label: 'Year', needed: true, names: ['year', 'modelyear', 'vehicleyear', 'yr'] },
  make: { label: 'Make', needed: true, names: ['make', 'vehiclemake', 'manufacturer'] },
  model: { label: 'Model', needed: true, names: ['model', 'vehiclemodel', 'modelname'] },
  mileage: {
    label: 'Mileage',
    needed: true,
    names: ['mileage', 'miles', 'odometer', 'odometerreading', 'odo'],
  },
  price: {
    label: 'Price',
    needed: true,
    names: [
      ...['askingprice', 'internetprice', 'advertisedprice', 'sellingprice', 'saleprice', 'price'],
      ...['listprice', 'retailprice'],
    ],
  },
  vin: { label: 'VIN', names: ['vin', 'vinnumber', 'vehicleidentificationnumber'] },
  trim: { label: 'Trim', names: ['trim', 'trimlevel', 'series'] },
  condition: { label: 'Condition', names: ['condition', 'vehiclecondition', 'newused'] },
  exteriorColor: {
    label: 'Exterior color',
    names: ['exteriorcolor', 'extcolor', 'exterior', 'color', 'exteriorcolour', 'colour'],
  },
  interiorColor: {
    label: 'Interior color',
    names: ['interiorcolor', 'intcolor', 'interior', 'interiorcolour'],
  },
  bodyStyle: { label: 'Body style', names: ['bodystyle', 'body', 'bodytype'] },
  drivetrain: { label: 'Drivetrain', names: ['drivetrain', 'drivetype', 'driveline', 'drive'] },
  transmission: {
    label: 'Transmission',
    names: ['transmission', 'transmissiontype', 'trans'],
  },
  fuelType: { label: 'Fuel', names: ['fueltype', 'fuel'] },
  description: { label: 'Description', names: ['description', 'vehicledescription'] },
};
const FIELDS = Object.keys(COLUMNS) as Field[];

export const CAR_LIST_COLUMNS = {
  needed: FIELDS.filter((f) => COLUMNS[f].needed).map((f) => COLUMNS[f].label),
  optional: FIELDS.filter((f) => !COLUMNS[f].needed).map((f) => COLUMNS[f].label),
};

/** A made-up list to start from: every column Carza reads, and two cars. */
export const CAR_LIST_EXAMPLE = [
  FIELDS.map((f) => COLUMNS[f].label),
  ...[
    'A1001|2021|Ford|F-150|32,450|38995||Lariat|Used|Blue|Black|Pickup|4WD|Automatic|Gas|One owner.',
    'A1002|2019|Honda|Civic|41,200|18500||EX|Certified|White|Gray|Sedan|FWD|CVT|Gas|',
  ].map((car) => car.split('|')),
];

// The choices of the Add Vehicle form, as dealers' lists write them. The first rule that fits decides.
// "Like new" isn't new, and "Non-certified" isn't certified.
const CONDITIONS: [RegExp, ListingCondition][] = [
  [/^c$|^cpo$|^(?!.*\b(non|not)\b).*certified/i, 'certified'],
  [/^u$|\bused|pre-?owned/i, 'used'],
  [/^n$|^(brand[- ]?)?new\b/i, 'new'],
];
const BODIES: [RegExp, BodyStyle][] = [
  [/convertible|cabriolet|roadster|spider|spyder/i, 'convertible'],
  [/hatch/i, 'hatchback'],
  [/wagon/i, 'wagon'],
  [/coupe|2dr car/i, 'coupe'],
  [/sedan|saloon|4dr car/i, 'sedan'],
  [/crossover|\bcuv\b/i, 'crossover'],
  [/\bsuv\b|sport utility/i, 'suv'],
  [/pick-?\s?up|truck|\bcab\b/i, 'pickup'],
  [/mini-?\s?van/i, 'minivan'],
  [/\bvan\b/i, 'van'],
];
const DRIVETRAINS: [RegExp, Drivetrain][] = [
  [/\bawd\b|all[- ]wheel/i, 'awd'],
  [/\b4wd\b|4x4|(four|4)[- ]wheel/i, '4wd'],
  [/\bfwd\b|front[- ]wheel/i, 'fwd'],
  [/\brwd\b|rear[- ]wheel/i, 'rwd'],
];
const TRANSMISSIONS: [RegExp, Transmission][] = [
  [/cvt|variable/i, 'cvt'],
  [/dct|dual[- ]clutch|pdk|dsg|automated manual/i, 'dct'],
  [/auto|^a$/i, 'automatic'],
  [/manual|^m$/i, 'manual'],
];
const FUELS: [RegExp, FuelType][] = [
  [/plug|phev/i, 'plug_in_hybrid'],
  [/hybrid|gas.*electric/i, 'hybrid'],
  [/electric|\bb?ev\b/i, 'electric'],
  [/diesel/i, 'diesel'],
  [/flex|e85/i, 'flex'],
  [/gas|unleaded|petrol/i, 'gasoline'],
];
const CHOICES = {
  bodyStyle: BODIES,
  drivetrain: DRIVETRAINS,
  transmission: TRANSMISSIONS,
  fuelType: FUELS,
} satisfies Partial<Record<Field, [RegExp, string][]>>;

const choice = <T>(rules: [RegExp, T][], text: string) =>
  rules.find(([says]) => says.test(text))?.[1];

/** "F-150", "F 150" and "f150" are one name. */
const plain = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** What dealer systems write in a price nobody has set. */
const NO_PRICE = /^\$?0+(\.0+)?$/;

const only = <T>(found: T[]) => (found.length === 1 ? found[0] : undefined);

function findMake({ makes }: VehicleCatalog, typed: string) {
  const name = plain(vehicleSearchText(typed) ?? '');
  return (
    makes.find((make) => plain(make.name) === name) ??
    // "Mercedes" for Mercedes-Benz, when only one make begins that way.
    (name.length >= 4 ? only(makes.filter((make) => plain(make.name).startsWith(name))) : undefined)
  );
}

/**
 * The model a cell names, and what else the cell says, which belongs with the trim: "Silverado 1500 LT"
 * is a Silverado 1500, and LT. The longest name wins, so "Range Rover Sport HSE" isn't a Range Rover.
 * "F-250 Lariat" finds the F-250 Super Duty, the only model whose name begins like that.
 */
function findModel(models: VehicleCatalog['models'], typed: string) {
  // The cell's beginnings, the longest first: each as a plain name, with the words after it.
  const beginnings = [...typed.matchAll(/[\p{L}\p{N}]+/gu)]
    .map((word) => word.index + word[0].length)
    .reverse()
    .map((end) => ({
      name: plain(typed.slice(0, end)),
      rest: typed.slice(end).replace(/^[^\p{L}\p{N}]+/u, ''),
    }));
  for (const { name, rest } of beginnings) {
    const model = models.find((m) => plain(m.name) === name);
    if (model) return { model, rest };
  }
  for (const { name, rest } of beginnings) {
    const model = name.length >= 3 && only(models.filter((m) => plain(m.name).startsWith(name)));
    if (model) return { model, rest };
  }
  return undefined;
}

/** What the model's cell says after the model, and what the trim's own cell says: once, if both say it. */
function wholeTrim(rest: string, typed: string) {
  const words = (text: string) => text.split(/\s+/).map(plain);
  const within = (text: string, other: string) =>
    words(text).every((word) => words(other).includes(word));
  if (!rest || within(rest, typed)) return typed;
  return !typed || within(typed, rest) ? rest : `${rest} ${typed}`;
}

/** What a model Carza doesn't know may be: "3 Series" for "328i", or the four Silverados for "Silverado". */
function similarModels(models: VehicleCatalog['models'], typed: string) {
  const beginsWith = (start: string) => models.filter((m) => plain(m.name).startsWith(start));
  const [first = ''] = typed.split(/[^\p{L}\p{N}]+/u);
  const close = beginsWith(plain(first));
  return (close.length ? close : beginsWith(plain(first).slice(0, 1)))
    .slice(0, 6)
    .map((m) => m.name)
    .join(', ');
}

export type ListedCar = {
  /** Its row in the spreadsheet, as the spreadsheet counts them. */
  row: number;
  title: string;
  stockNumber: string;
  /** What the Add Vehicle form would send, once nothing is wrong with the row. */
  car: DealerListing | null;
  /** What to put right in the file before this car can be added. */
  problems: string[];
  /** Optional facts Carza couldn't read, which it leaves blank. */
  leftBlank: string[];
};

/**
 * Reads a dealership's list of cars. `have` is the stock numbers it already has on Carza: those rows are
 * counted and left alone. Says why when the file isn't a list of cars at all.
 */
export function readCarList(
  text: string,
  catalog: VehicleCatalog,
  have: ReadonlySet<string> = new Set(),
): { problem: string } | { problem?: undefined; cars: ListedCar[]; alreadyHere: number } {
  const rows = parseCsv(text);
  // Where a field is: every column called something like it, the likeliest first.
  const places = (cells: string[], field: Field) => {
    const names = cells.map(plain);
    return COLUMNS[field].names.map((name) => names.indexOf(name)).filter((at) => at >= 0);
  };
  // The row with the columns' names: usually the first, though some reports print a title above it.
  const head = rows.findIndex((cells) => FIELDS.filter((f) => places(cells, f).length).length > 2);
  const header = rows[head];
  if (!header)
    return {
      problem: `Carza can’t find the names of the columns. The first row has to name them: ${CAR_LIST_COLUMNS.needed.join(', ')}.`,
    };
  const at = new Map(FIELDS.map((field) => [field, places(header, field)]));
  const missing = FIELDS.filter((f) => COLUMNS[f].needed && !at.get(f)?.length);
  if (missing.length)
    return {
      problem: `The file has no column for: ${missing.map((f) => COLUMNS[f].label).join(', ')}.`,
    };

  const cars: ListedCar[] = [];
  let alreadyHere = 0;
  const seen = { stockNumber: new Map<string, number>(), vin: new Map<string, number>() };
  for (const [index, cells] of rows.entries()) {
    if (index <= head || cells.every((cell) => !cell.trim())) continue;
    // A list can have a Price and a Sale Price, with the second one filled in for some cars only.
    const read = (field: Field) =>
      (at.get(field) ?? [])
        .map((column) => cells[column]?.trim() ?? '')
        .find((text) => text && !(field === 'price' && NO_PRICE.test(text))) ?? '';
    if (have.has(read('stockNumber'))) {
      alreadyHere++;
      continue;
    }
    cars.push(readCar(read, index + 1, catalog, seen));
  }
  if (cars.length > LIMITS.importCarsMax)
    return {
      problem: `That file has ${cars.length} cars. Add at most ${LIMITS.importCarsMax} at a time.`,
    };
  if (!cars.length && !alreadyHere) return { problem: 'There are no cars in that file.' };
  return { cars, alreadyHere };
}

function readCar(
  read: (field: Field) => string,
  row: number,
  catalog: VehicleCatalog,
  seen: Record<'stockNumber' | 'vin', Map<string, number>>,
): ListedCar {
  const problems: string[] = [];
  const blank = new Set(FIELDS.filter((f) => COLUMNS[f].needed && !read(f)));
  for (const field of blank) problems.push(`${COLUMNS[field].label} is missing.`);

  const make = findMake(catalog, read('make'));
  const models = catalog.models.filter((m) => m.make_id === make?.id);
  const found = findModel(models, read('model'));
  if (!make && !blank.has('make')) problems.push(`Carza doesn’t know the make “${read('make')}”.`);
  if (make && !found && !blank.has('model')) {
    const close = similarModels(models, read('model'));
    problems.push(
      `Carza doesn’t know a ${make.name} called “${read('model')}”.${close ? ` Try: ${close}.` : ''}`,
    );
  }

  const condition = choice(CONDITIONS, read('condition'));
  if (read('condition') && !condition) problems.push('Condition: write New, Used or Certified.');

  const choices = Object.entries(CHOICES).map(([field, rules]) => {
    const said = read(field as Field);
    const known = said ? choice<string>(rules, said) : undefined;
    return { field: field as Field, said, known };
  });

  const trim = wholeTrim(found?.rest ?? '', read('trim'));
  const checked = dealerListingSchema.safeParse({
    year: read('year'),
    makeId: make?.id,
    modelId: found?.model.id,
    trim,
    stockNumber: read('stockNumber'),
    vin: read('vin').replace(/[\s-]/g, ''),
    mileage: read('mileage').replace(/(\.0+)?\s*(mi|miles)?\.?$/i, ''),
    price: read('price').replace(/\.0+$/, ''),
    condition,
    exteriorColor: read('exteriorColor'),
    interiorColor: read('interiorColor'),
    description: read('description'),
    ...Object.fromEntries(choices.map(({ field, known }) => [field, known])),
  });
  for (const issue of checked.error?.issues ?? []) {
    const field = issue.path[0] as Field | 'makeId' | 'modelId';
    if (field === 'makeId' || field === 'modelId' || blank.has(field)) continue;
    problems.push(`${COLUMNS[field].label}: ${issue.message}`);
  }

  // Twice in one file: the first one is added, and the second says where it is.
  for (const field of ['stockNumber', 'vin'] as const) {
    const value = checked.data?.[field];
    if (!value) continue;
    const before = seen[field].get(value);
    if (before) problems.push(`${COLUMNS[field].label}: the same as on row ${before}.`);
    else seen[field].set(value, row);
  }

  return {
    row,
    title:
      vehicleTitle({
        year: Number(read('year')) || 0,
        make: make?.name ?? read('make'),
        model: found?.model.name ?? read('model'),
        trim,
      }) || 'A car with no name',
    stockNumber: read('stockNumber'),
    car: problems.length ? null : (checked.data ?? null),
    problems,
    leftBlank: choices
      .filter(({ said, known }) => said && !known)
      .map(({ field, said }) => `${COLUMNS[field].label} “${said}”`),
  };
}

import { describe, expect, it } from 'vitest';
import { LIMITS } from '../constants/limits';
import { CAR_LIST_COLUMNS, CAR_LIST_EXAMPLE, readCarList } from './car-list';
import { toCsv } from './csv';

const FORD = 1;
const CHEVROLET = 2;
const LAND_ROVER = 3;
const MERCEDES = 4;
const HONDA = 5;
const catalog = {
  makes: [
    { id: FORD, name: 'Ford' },
    { id: CHEVROLET, name: 'Chevrolet' },
    { id: LAND_ROVER, name: 'Land Rover' },
    { id: MERCEDES, name: 'Mercedes-Benz' },
    { id: HONDA, name: 'Honda' },
  ],
  models: [
    { id: 11, make_id: FORD, name: 'F-150' },
    { id: 12, make_id: FORD, name: 'F-250 Super Duty' },
    { id: 21, make_id: CHEVROLET, name: 'Silverado 1500' },
    { id: 22, make_id: CHEVROLET, name: 'Silverado 2500HD' },
    { id: 31, make_id: LAND_ROVER, name: 'Range Rover' },
    { id: 32, make_id: LAND_ROVER, name: 'Range Rover Sport' },
    { id: 41, make_id: MERCEDES, name: 'C-Class' },
    { id: 42, make_id: MERCEDES, name: 'CLA' },
    { id: 51, make_id: HONDA, name: 'Civic' },
    { id: 52, make_id: HONDA, name: 'CR-V' },
  ],
};

/** The cars of a file that Carza can read. */
function cars(text: string, have: string[] = []) {
  const read = readCarList(text, catalog, new Set(have));
  if (read.problem !== undefined) throw new Error(read.problem);
  return read.cars;
}
const HEAD = 'Stock number,Year,Make,Model,Mileage,Price';
/** One car whose row says this, under the six columns every list needs. */
const one = (row: string, more = '') => cars(`${HEAD}${more}\n${row}`)[0];

describe('a list of cars', () => {
  it('reads the example Carza hands out', () => {
    const list = cars(toCsv(CAR_LIST_EXAMPLE));
    expect(list.map((c) => c.problems)).toEqual([[], []]);
    expect(list[0]).toMatchObject({
      row: 2,
      title: '2021 Ford F-150 Lariat',
      stockNumber: 'A1001',
      leftBlank: [],
      car: {
        year: 2021,
        makeId: FORD,
        modelId: 11,
        trim: 'Lariat',
        mileage: 32450,
        price: 38995,
        condition: 'used',
        bodyStyle: 'pickup',
        drivetrain: '4wd',
        transmission: 'automatic',
        fuelType: 'gasoline',
        exteriorColor: 'Blue',
        description: 'One owner.',
      },
    });
    expect(list[1]?.car).toMatchObject({ condition: 'certified', transmission: 'cvt' });
  });

  it('knows columns by the names dealer systems give them, in any order, under a title', () => {
    const list = cars(
      [
        'Inventory report,,,,,,,',
        'VIN,Stock #,Model Year,Make,Model,Series,Odometer,Internet Price,Cost,New/Used',
        '1hgcm82633a004352,H77,2020,HONDA,Cr-V,EX-L,"41,020 mi","$24,995.00",19000,U',
      ].join('\n'),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      row: 3,
      title: '2020 Honda CR-V EX-L',
      problems: [],
      car: { vin: '1HGCM82633A004352', mileage: 41020, price: 24995, condition: 'used' },
    });
    // What the dealership paid is nobody's business: nothing reads it.
    expect(JSON.stringify(list)).not.toContain('19000');
  });

  it('finds the make and model however they are written, and keeps the rest for the trim', () => {
    const found = (make: string, model: string) => {
      const car = one(`A1,2020,${make},${model},1000,20000`);
      return car?.problems.length ? car.problems : [car?.car?.modelId, car?.car?.trim];
    };
    expect(found('chevy', 'Silverado 1500 LT')).toEqual([21, 'LT']);
    expect(found('Chevrolet', 'silverado 2500 HD')).toEqual([22, undefined]);
    expect(found('Land Rover', 'Range Rover')).toEqual([31, undefined]);
    expect(found('LANDROVER', 'Range Rover Sport HSE')).toEqual([32, 'HSE']);
    expect(found('Mercedes', 'C Class')).toEqual([41, undefined]);
    expect(found('Ford', 'F150 SuperCrew')).toEqual([11, 'SuperCrew']);
    expect(found('Ford', 'F-250 Lariat')).toEqual([12, 'Lariat']);
    // Two models begin with it, or none does: it says so, and guesses nothing.
    expect(found('Chevrolet', 'Silverado')).toEqual([
      'Carza doesn’t know a Chevrolet called “Silverado”. Try: Silverado 1500, Silverado 2500HD.',
    ]);
    expect(found('Mercedes-Benz', 'C 300')).toEqual([
      'Carza doesn’t know a Mercedes-Benz called “C 300”. Try: C-Class, CLA.',
    ]);
    expect(found('Honda', 'Accrod')).toEqual(['Carza doesn’t know a Honda called “Accrod”.']);
    expect(found('Honda', 'Crv Touring')).toEqual([52, 'Touring']);
    expect(found('Frod', 'F-150')).toEqual(['Carza doesn’t know the make “Frod”.']);
  });

  it('says what is wrong with a row, and still reads the others', () => {
    const list = cars(
      [
        `${HEAD},VIN,Condition`,
        'A1,2020,Honda,Civic,1000,20000,,',
        ',2020,Honda,Civic,,20000,,',
        'A3,1820,Honda,Civic,TMU,call,ABC,Salvage',
        'A1,2021,Honda,Civic,1000,20000,,',
        '',
        'A5,2021,Honda,Civic,1000,20000,,New',
      ].join('\n'),
    );
    expect(list.map((c) => [c.row, c.problems])).toEqual([
      [2, []],
      [3, ['Stock number is missing.', 'Mileage is missing.']],
      [
        4,
        [
          'Condition: write New, Used or Certified.',
          'Year: Enter a year from 1900 on.',
          'VIN: A VIN is 17 letters and numbers.',
          'Mileage: Enter the mileage.',
          'Price: Enter the asking price in dollars.',
        ],
      ],
      [5, ['Stock number: the same as on row 2.']],
      [7, []],
    ]);
    // Nothing is sent for a row with a problem.
    expect(list.map((c) => c.car !== null)).toEqual([true, false, false, false, true]);
  });

  it('leaves an optional fact blank when it can’t read it, and says which', () => {
    const car = one(
      'A1,2020,Honda,Civic,1000,20000,Spaceship,Front Wheel Drive',
      ',Body,Drivetrain',
    );
    expect(car?.problems).toEqual([]);
    expect(car?.leftBlank).toEqual(['Body style “Spaceship”']);
    expect(car?.car).toMatchObject({ drivetrain: 'fwd', bodyStyle: undefined });
  });

  it.each([
    ['Sport Utility', 'Gas/Electric Hybrid', '8-Speed Automatic', 'suv', 'hybrid', 'automatic'],
    ['Crew Cab Pickup', 'Flex Fuel', 'Continuously Variable', 'pickup', 'flex', 'cvt'],
    ['4dr Car', 'Plug-In Hybrid', '7-Speed Dual Clutch', 'sedan', 'plug_in_hybrid', 'dct'],
    ['Mini-van', 'Electric', 'A', 'minivan', 'electric', 'automatic'],
    ['Cargo Van', 'Diesel', '6-Speed Manual', 'van', 'diesel', 'manual'],
  ])('reads %s, %s and %s', (body, fuel, transmission, bodyStyle, fuelType, box) => {
    const car = one(
      `A1,2020,Honda,Civic,1000,20000,${body},${fuel},${transmission}`,
      ',Body Type,Fuel,Trans',
    );
    expect(car?.leftBlank).toEqual([]);
    expect(car?.car).toMatchObject({ bodyStyle, fuelType, transmission: box });
  });

  it.each([
    ['New', 'new'],
    ['NEW - Demo', 'new'],
    ['Brand New', 'new'],
    ['n', 'new'],
    ['Pre-Owned', 'used'],
    ['Used, like new', 'used'],
    ['Used (Non-Certified)', 'used'],
    ['Certified Pre-Owned', 'certified'],
    ['CPO', 'certified'],
    ['', 'used'],
  ])('reads the condition %j as %s', (said, condition) => {
    const car = one(`A1,2020,Honda,Civic,1000,20000,"${said}"`, ',Condition');
    expect(car?.problems).toEqual([]);
    expect(car?.car?.condition).toBe(condition);
  });

  it.each(['Like New', 'Non-Certified', 'Not certified', 'Renewed'])(
    'asks what %j means',
    (said) => {
      const car = one(`A1,2020,Honda,Civic,1000,20000,${said}`, ',Condition');
      expect(car?.problems).toEqual(['Condition: write New, Used or Certified.']);
    },
  );

  it('takes the next price column where the likeliest one is empty', () => {
    const list = cars(
      [
        'Stock,Year,Make,Model,Miles,Price,Sale Price',
        'A1,2020,Honda,Civic,1000,20000,18500',
        'A2,2020,Honda,Civic,1000,20000,',
        'A3,2020,Honda,Civic,1000,20000,$0.00',
        'A4,2020,Honda,Civic,1000,,0',
      ].join('\n'),
    );
    expect(list.map((c) => c.car?.price ?? c.problems)).toEqual([
      18500,
      20000,
      20000,
      ['Price is missing.'],
    ]);
  });

  it('says a trim once when the model says it too', () => {
    const trim = (model: string, said: string) =>
      one(`A1,2020,Chevrolet,${model},1000,20000,${said}`, ',Trim')?.car?.trim;
    expect(trim('Silverado 1500 LT', 'LT')).toBe('LT');
    expect(trim('Silverado 1500 LT', 'Crew Cab LT')).toBe('Crew Cab LT');
    expect(trim('Silverado 1500 LT Crew Cab', 'lt')).toBe('LT Crew Cab');
    expect(trim('Silverado 1500 Crew Cab', 'LT')).toBe('Crew Cab LT');
    expect(trim('Silverado 1500', 'LT')).toBe('LT');
    expect(trim('Silverado 1500 LT', '')).toBe('LT');
    expect(trim('Silverado 1500', '')).toBeUndefined();
  });

  it('leaves alone what the dealership already has', () => {
    const read = readCarList(
      `${HEAD}\nA1,2020,Honda,Civic,1000,20000\nA2,2021,Honda,Civic,1000,20000`,
      catalog,
      new Set(['A1']),
    );
    expect(read).toMatchObject({ alreadyHere: 1, cars: [{ stockNumber: 'A2' }] });
  });

  it('says why a file can’t be read as a list of cars', () => {
    const why = (text: string) => readCarList(text, catalog).problem;
    expect(why('Dear team,\nplease find the cars attached.')).toContain(
      CAR_LIST_COLUMNS.needed.join(', '),
    );
    expect(why('Stock,Year,Make,Model\nA1,2020,Honda,Civic')).toBe(
      'The file has no column for: Mileage, Price.',
    );
    expect(why(HEAD)).toBe('There are no cars in that file.');
    const many = Array.from(
      { length: LIMITS.importCarsMax + 1 },
      (_, i) => `A${i},2020,Honda,Civic,1000,20000`,
    );
    expect(why([HEAD, ...many].join('\n'))).toBe(
      'That file has 501 cars. Add at most 500 at a time.',
    );
  });
});

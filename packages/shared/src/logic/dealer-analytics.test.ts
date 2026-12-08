import { describe, expect, it } from 'vitest';
import {
  dealerPerformance,
  formatRate,
  interestSummary,
  viewsByVehicle,
  type CarPerformance,
} from './dealer-analytics';

const car = (overrides: Partial<CarPerformance>): CarPerformance => ({
  id: 'x',
  title: '2024 Land Rover Range Rover SV',
  stockNumber: 'R2087',
  status: 'active',
  views: 0,
  views30d: 0,
  leads: 0,
  testDrives: 0,
  offers: 0,
  sale: null,
  ...overrides,
});

const lot = [
  car({ id: 'range', views: 328, views30d: 120, leads: 6, testDrives: 2, offers: 2 }),
  car({ id: 'porsche', views: 187, views30d: 187, leads: 3 }),
  car({
    id: 'ferrari',
    status: 'sold',
    views: 246,
    leads: 4,
    offers: 1,
    sale: { source: 'carza', amountCents: 449_000_00 },
  }),
  car({
    id: 'g63',
    status: 'sold',
    views: 154,
    sale: { source: 'elsewhere', amountCents: 185_000_00 },
  }),
  car({ id: 'paused', status: 'paused' }),
  car({ id: 'draft', status: 'draft', views: 999, leads: 99 }),
];

describe('dealerPerformance', () => {
  const p = dealerPerformance(lot);

  it('adds up what buyers did, leaving drafts out', () => {
    expect(p).toMatchObject({
      views: 915,
      views30d: 307,
      leads: 13,
      testDrives: 2,
      offers: 3,
      listed: 5,
      active: 2,
    });
  });

  it('separates sales on Carza from sales elsewhere, and totals what was recorded', () => {
    expect(p).toMatchObject({ sold: 2, soldOnCarza: 1, soldElsewhere: 1 });
    expect(p.salesValueCents).toBe(634_000_00);
  });

  it('works out rates from the real counts', () => {
    expect(p.inquiryRate).toBeCloseTo(13 / 915);
    expect(p.offerRate).toBeCloseTo(3 / 915);
    expect(p.sellThrough).toBeCloseTo(2 / 5);
  });

  it('has no rate where there is nothing to measure, rather than a made-up zero', () => {
    const empty = dealerPerformance([]);
    expect(empty).toMatchObject({ views: 0, sold: 0, salesValueCents: 0 });
    expect(empty.inquiryRate).toBeNull();
    expect(empty.sellThrough).toBeNull();
    expect(dealerPerformance([car({})]).inquiryRate).toBeNull();
    expect(dealerPerformance([car({})]).sellThrough).toBe(0);
  });
});

describe('formatRate', () => {
  it('reads as a percentage, or a dash when there is none', () => {
    expect(formatRate(null)).toBe('—');
    expect(formatRate(0)).toBe('0%');
    expect(formatRate(13 / 915)).toBe('1.4%');
    expect(formatRate(0.4)).toBe('40%');
    expect(formatRate(1)).toBe('100%');
    expect(formatRate(0.05)).toBe('5%');
  });
});

describe('viewsByVehicle', () => {
  it('lists the cars buyers touched, most viewed first, against the most viewed', () => {
    const { rows, untouched } = viewsByVehicle(lot);
    expect(rows.map((r) => r.id)).toEqual(['range', 'ferrari', 'porsche', 'g63']);
    expect(rows[0]?.share).toBe(1);
    expect(rows[2]?.share).toBeCloseTo(187 / 328);
    expect(untouched).toBe(1);
  });

  it('keeps a car with interest but no counted views, without dividing by zero', () => {
    const { rows } = viewsByVehicle([car({ id: 'asked', leads: 1 })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.share).toBe(0);
  });
});

describe('interestSummary', () => {
  it('names only what happened', () => {
    expect(interestSummary({ leads: 4, testDrives: 1, offers: 2 })).toBe(
      '4 inquiries · 1 test drive · 2 offers',
    );
    expect(interestSummary({ leads: 1, testDrives: 0, offers: 0 })).toBe('1 inquiry');
    expect(interestSummary({ leads: 0, testDrives: 0, offers: 0 })).toBe('');
  });
});

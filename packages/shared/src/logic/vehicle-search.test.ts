import { describe, expect, it } from 'vitest';
import { toSearchQuery } from '../schemas/search';
import {
  SEARCH_BODY_STYLES,
  SEARCH_POPULAR_MAKES,
  applySearchIntent,
  describeSearch,
  filtersFromQuery,
  readRecentSearches,
  recentSearchQuery,
  rememberSearch,
  type RecentSearch,
} from './vehicle-search';

const apply = (current: string, intent: Parameters<typeof applySearchIntent>[1]) =>
  toSearchQuery(applySearchIntent(filtersFromQuery(current), intent));

describe('what the search screen offers', () => {
  it('keeps the body styles in the order of the artwork, and the makes that have a badge', () => {
    expect(SEARCH_BODY_STYLES.map((style) => style.label)).toEqual([
      'Sedan',
      'SUV / Crossover',
      'Hatchback',
      'Convertible',
      'Minivan',
      'Pickup Truck',
      'Coupe',
      'Wagon',
    ]);
    expect(SEARCH_BODY_STYLES[5].values).toEqual(['pickup']);
    expect(SEARCH_POPULAR_MAKES.map((make) => make.slug)).toEqual([
      'audi',
      'bmw',
      'chevrolet',
      'dodge',
      'ford',
      'gmc',
      'honda',
      'hyundai',
      'jeep',
      'kia',
      'lexus',
      'mazda',
      'mercedes-benz',
      'nissan',
    ]);
  });
});

describe('a choice on the search screen', () => {
  it('a new make drops the old make’s model and the typed words, keeps every other filter, and starts at page one', () => {
    const current =
      'q=old&make=bmw&model=m5&priceMin=5000&priceMax=70000&seller=private&zip=84001&radius=50&page=9';
    expect(apply(current, { kind: 'make', slug: 'audi' })).toBe(
      'make=audi&priceMin=5000&priceMax=70000&seller=private&zip=84001&radius=50',
    );
    // The same make again keeps its model.
    expect(apply(current, { kind: 'make', slug: 'bmw' })).toBe(
      'make=bmw&model=m5&priceMin=5000&priceMax=70000&seller=private&zip=84001&radius=50',
    );
  });

  it('SUV / Crossover asks for both, in place of the body styles there were, with the rest intact', () => {
    const result = applySearchIntent(
      filtersFromQuery(
        'body=sedan&body=wagon&drive=4wd&drive=awd&seller=dealer&q=old&sort=price_asc&nationwide=1',
      ),
      { kind: 'body', values: SEARCH_BODY_STYLES[1].values },
    );
    expect(result.body).toEqual(['suv', 'crossover']);
    expect(result.drive).toEqual(['4wd', 'awd']);
    expect(result).toMatchObject({ seller: 'dealer', sort: 'price_asc', nationwide: '1' });
    expect(result.q).toBeUndefined();
  });

  it('typed words replace the words there were: accents and signs kept, blanks trimmed, nothing means no words', () => {
    expect(
      apply('q=discard&yearMin=2020&page=4', { kind: 'text', text: ' Huracán & M5 + Golf ' }),
    ).toBe('q=Hurac%C3%A1n%20%26%20M5%20%2B%20Golf&yearMin=2020');
    expect(apply('q=old', { kind: 'text', text: '   ' })).toBe('');
    // No seller is chosen for anyone: dealers' and members' cars stay together.
    expect(
      applySearchIntent(filtersFromQuery(''), { kind: 'text', text: 'm5' }).seller,
    ).toBeUndefined();
    // Longer than a link's words can be: cut, not thrown away.
    expect(
      applySearchIntent(filtersFromQuery(''), { kind: 'text', text: 'x'.repeat(300) }).q,
    ).toHaveLength(100);
  });

  it('reads a link’s words as the browser does, and drops what it cannot read', () => {
    expect(
      toSearchQuery(filtersFromQuery('?q=range+rover&make=land-rover&q=%E0%A4%A&__proto__=x')),
    ).toBe('q=range%20rover&make=land-rover');
  });

  it('a choice can never write what a link could not hold', () => {
    expect(apply('priceMax=30000', { kind: 'make', slug: 'Not A Slug!' })).toBe('priceMax=30000');
    expect(apply('priceMax=30000', { kind: 'body', values: ['spaceship' as never, 'coupe'] })).toBe(
      'priceMax=30000&body=coupe',
    );
  });

  it('a remembered search replaces the whole search and keeps only where the list is looking now', () => {
    const saved =
      'q=RS+6&make=audi&body=wagon&body=hatchback&seller=dealer&mileageMax=50000&sort=year_desc&zip=12345&lat=1&lng=1&token=secret&page=4';
    const now = 'zip=84604&radius=25&fuel=diesel&seller=private&page=9';
    expect(apply(now, { kind: 'recent', params: saved })).toBe(
      'q=RS%206&make=audi&mileageMax=50000&body=wagon&body=hatchback&seller=dealer&zip=84604&radius=25&sort=year_desc',
    );
    // Nationwide now stays nationwide, whatever place the search had when it was kept.
    expect(apply('nationwide=1', { kind: 'recent', params: 'make=kia&zip=12345' })).toBe(
      'make=kia&nationwide=1',
    );
  });
});

describe('what is kept of a search', () => {
  it('leaves out the place, the page, anything the Marketplace doesn’t know, and repeats', () => {
    const input =
      'make=ford&model=f-150&yearMax=2026&color=Blue&priceMin=0&seller=all&priceMax=-10&body=invalid&yearMin=na' +
      '&drive=awd&drive=awd&fuel=hybrid&trans=automatic&condition=used&lat=40&lng=-111&zip=12345&radius=500' +
      '&nationwide=1&token=secret&access_token=private&session=1234&redirect=wherever&page=2&cursor=abc&sort=invalid';
    expect(recentSearchQuery(filtersFromQuery(input))).toBe(
      'make=ford&model=f-150&yearMax=2026&priceMin=0&fuel=hybrid&drive=awd&trans=automatic&condition=used',
    );
  });

  it('names a search by its words, else its make and model, else its body style, else its first filter', () => {
    const names = { make: 'BMW', model: 'M5' };
    expect(describeSearch(filtersFromQuery('q=bmw+m5&priceMax=90000'), names)).toEqual({
      label: 'bmw m5',
      extraFilters: 1,
    });
    expect(describeSearch(filtersFromQuery('make=bmw'), names)).toEqual({
      label: 'BMW',
      extraFilters: 0,
    });
    expect(
      describeSearch(
        filtersFromQuery('make=bmw&model=m5&priceMin=1&priceMax=9&seller=dealer'),
        names,
      ),
    ).toEqual({ label: 'BMW M5', extraFilters: 2 });
    expect(describeSearch(filtersFromQuery('body=suv&body=crossover&seller=dealer'))).toEqual({
      label: 'SUV / Crossover',
      extraFilters: 1,
    });
    expect(describeSearch(filtersFromQuery('body=sedan&body=wagon'))).toEqual({
      label: 'Sedan, Wagon',
      extraFilters: 0,
    });
    expect(describeSearch(filtersFromQuery('priceMax=30000&yearMin=2018'))).toEqual({
      label: 'Up to $30,000',
      extraFilters: 1,
    });
    // A place, a page and an order are not a search to remember.
    expect(
      describeSearch(filtersFromQuery('zip=84101&radius=25&sort=price_asc&page=3')),
    ).toBeNull();
    // A make the catalog doesn't know has no name to show.
    expect(describeSearch(filtersFromQuery('make=zzz'))).toBeNull();
  });
});

describe('the list of recent searches', () => {
  it('is newest first, never holds a search twice, and stops at five', () => {
    let rows: RecentSearch[] = [];
    for (let i = 0; i < 7; i++)
      rows = rememberSearch(rows, String(i), filtersFromQuery(`q=test${i}`));
    expect(rows.map((row) => row.id)).toEqual(['6', '5', '4', '3', '2']);
    // The same search again, from somewhere else and on another page, moves to the top.
    rows = rememberSearch(rows, '7', filtersFromQuery('q=test4&lat=30&lng=-97&page=2'));
    expect(rows.map((row) => row.id)).toEqual(['7', '6', '5', '3', '2']);
    expect(rows[0]).toEqual({ id: '7', label: 'test4', extraFilters: 0, params: 'q=test4' });
    // Long words in any alphabet are kept; an id the list can't hold is not.
    const accented = 'é'.repeat(100);
    expect(rememberSearch([], 'a', filtersFromQuery(`q=${accented}`))[0]?.label).toBe(accented);
    expect(rememberSearch(rows, 'x'.repeat(65), filtersFromQuery('q=ok'))).toEqual(rows);
    // Nothing to remember: the list is as it was.
    expect(rememberSearch(rows, 'skip', filtersFromQuery('sort=price_asc&zip=84101'))).toEqual(
      rows,
    );
  });

  it('is read back through the Marketplace’s own rules, whatever was stored', () => {
    const good = { id: 'a', label: 'BMW', extraFilters: 0, params: 'make=bmw' };
    expect(
      readRecentSearches([
        good,
        // The same search under another id.
        { ...good, id: 'b' },
        // Its place and page are not part of it; an unknown key is dropped.
        { id: 'c', label: 'Trucks', extraFilters: 1, params: 'body=pickup&zip=12345&page=7&x=1' },
        // Nothing left to search for.
        { id: 'd', label: 'Nowhere', extraFilters: 0, params: 'zip=12345&token=secret' },
        // Not a search at all.
        { id: 'e', label: '', extraFilters: 0, params: 'make=kia' },
        { id: 'f', label: 'No params', extraFilters: 0 },
        'make=audi',
        null,
        { id: 'g', label: 'Kia', extraFilters: -1, params: 'make=kia' },
        { id: 'h', label: 'Kia', extraFilters: 0, params: 'make=kia' },
      ]),
    ).toEqual([
      good,
      { id: 'c', label: 'Trucks', extraFilters: 1, params: 'body=pickup' },
      { id: 'h', label: 'Kia', extraFilters: 0, params: 'make=kia' },
    ]);
    for (const notAList of [null, undefined, 'x', 3, { 0: good }]) {
      expect(readRecentSearches(notAList)).toEqual([]);
    }
    // Never more than five, however many were stored.
    const many = Array.from({ length: 9 }, (_, i) => ({
      ...good,
      id: `m${i}`,
      params: `q=car${i}`,
    }));
    expect(readRecentSearches(many)).toHaveLength(5);
  });
});

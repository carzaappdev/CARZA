import { describe, expect, it } from 'vitest';
import { csvCell, parseCsv, toCsv } from './csv';

describe('csv', () => {
  it('leaves plain cells alone and quotes commas, quotes and line breaks', () => {
    expect(csvCell('a@b.com')).toBe('a@b.com');
    expect(csvCell('Smith, Jo')).toBe('"Smith, Jo"');
    expect(csvCell('Jo "JJ"')).toBe('"Jo ""JJ"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell(null)).toBe('');
  });

  it('defuses spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe(`"'+1"`);
    expect(csvCell('-1')).toBe(`"'-1"`);
    expect(csvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
  });

  it('builds a document with CRLF line endings', () => {
    expect(
      toCsv([
        ['email', 'name'],
        ['a@b.com', null],
      ]),
    ).toBe('email,name\r\na@b.com,\r\n');
  });
});

describe('reading a CSV file', () => {
  it('gives back what was written', () => {
    const rows = [
      ['Stock', 'Notes'],
      ['A-1', 'One owner, "like new"\nNo stories'],
      ['A-2', ''],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it('reads what spreadsheets save: a byte order mark, any line ending, semicolons or tabs', () => {
    expect(parseCsv('\uFEFFa,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a;b\r1,5;2\r')).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ]);
    expect(parseCsv('a\tb\r\n1\t2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('keeps an empty line, so rows keep their place', () => {
    expect(parseCsv('a,b\n\n1,2\n')).toEqual([['a', 'b'], [''], ['1', '2']]);
    expect(parseCsv('')).toEqual([]);
  });
});

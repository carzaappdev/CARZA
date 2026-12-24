'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { DownloadIcon, FileSpreadsheetIcon } from 'lucide-react';
import {
  CAR_LIST_COLUMNS,
  CAR_LIST_EXAMPLE,
  LIMITS,
  readCarList,
  toCsv,
  type ListedCar,
  type VehicleCatalog,
} from '@carza/shared';
import { importDealerListings } from '@/lib/actions/dealer-inventory';
import { cn } from '@/lib/utils';
import { dealerButton } from './ui';

const cars = (n: number) => `${n} ${n === 1 ? 'car' : 'cars'}`;

/**
 * What the file says. Null for an Excel workbook, which isn't text: one starts as a zip or an old
 * Office file does. Older spreadsheets save text in Windows' own letters.
 */
async function readText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const start = String.fromCharCode(...bytes.subarray(0, 2));
  if (start === 'PK' || start === '\u00d0\u00cf') return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * Import Cars: choose a CSV file, see what Carza made of every row, then add the cars that are ready.
 * The file is read here, in the browser; only the cars go to the server, a few at a time, and it checks
 * every one again.
 */
export function ImportCars({
  dealershipId,
  catalog,
  stockNumbers,
}: {
  dealershipId: string;
  catalog: VehicleCatalog;
  /** What the dealership has on Carza now, kept up to date as cars are added. */
  stockNumbers: string[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<{ name: string; cars: ListedCar[]; alreadyHere: number }>();
  const [problem, setProblem] = useState('');
  /** By row: why Carza didn't take that car. */
  const [refused, setRefused] = useState(new Map<number, string>());
  const [adding, setAdding] = useState(false);

  const have = new Set(stockNumbers);
  // The rows here were all new to Carza when the file was read: one it has now was added since, also
  // when the connection dropped before its answer came.
  const isAdded = (c: ListedCar) => !!c.car && have.has(c.car.stockNumber);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setList(undefined);
    setRefused(new Map());
    const text = await readText(file).catch(() => undefined);
    if (text === undefined) return setProblem('Couldn’t read that file. Choose it again.');
    if (text === null)
      return setProblem(
        'That’s an Excel workbook. Open it and save it as CSV (File, Save As, CSV), then choose that file.',
      );
    const read = readCarList(text, catalog, have);
    if (read.problem !== undefined) return setProblem(read.problem);
    setProblem('');
    setList({ name: file.name, cars: read.cars, alreadyHere: read.alreadyHere });
  }

  const added = list?.cars.filter(isAdded).length ?? 0;
  const wrong = list?.cars.filter((c) => !c.car || (refused.has(c.row) && !isAdded(c))) ?? [];
  const ready = list?.cars.filter((c) => !isAdded(c) && !wrong.includes(c)) ?? [];

  async function add() {
    setAdding(true);
    setProblem('');
    for (let i = 0; i < ready.length; i += LIMITS.importCarsBatch) {
      const batch = ready.slice(i, i + LIMITS.importCarsBatch);
      const result = await importDealerListings({
        dealershipId,
        cars: batch.map((c) => c.car),
      }).catch(() => null);
      if (!result?.ok) {
        setProblem(
          result?.error.message ??
            'The connection dropped. Press the button again to add the rest.',
        );
        break;
      }
      const why = batch.flatMap((c, n): [number, string][] => {
        const reason = result.data[n];
        return reason ? [[c.row, reason]] : [];
      });
      setRefused((before) => new Map([...before, ...why]));
    }
    setAdding(false);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="text-muted-foreground flex max-w-2xl flex-col gap-3 text-sm">
        <p>
          Add many cars at once from a spreadsheet, or from the system you keep them in. Save the
          list as a CSV file, with one car on each row and the names of the columns in the first
          row.
        </p>
        <p>
          <b className="text-foreground">Needed:</b> {CAR_LIST_COLUMNS.needed.join(', ')}.
          <br />
          <b className="text-foreground">If you have them:</b>{' '}
          {CAR_LIST_COLUMNS.optional.join(', ')}.
        </p>
        <p>
          The cars arrive as drafts, so nobody sees them until you’ve added their photos and put
          them on sale.
        </p>
      </div>

      <input
        ref={input}
        type="file"
        accept=".csv,text/csv,text/comma-separated-values"
        disabled={adding}
        className="sr-only"
        aria-label="Choose a CSV file"
        onChange={(e) => {
          void onPick(e.target.files?.[0]);
          // The same file can be chosen again once it's been put right.
          e.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={adding}
          onClick={() => input.current?.click()}
          className={dealerButton(list ? 'outline' : 'dark', 'min-h-11 px-4')}
        >
          <FileSpreadsheetIcon className="size-4" aria-hidden />
          {list ? 'Choose another file' : 'Choose a file'}
        </button>
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(toCsv(CAR_LIST_EXAMPLE))}`}
          download="carza-example.csv"
          className={dealerButton('text')}
        >
          <DownloadIcon className="size-4" aria-hidden /> Download an example
        </a>
      </div>

      {problem ? (
        <p role="alert" className="text-destructive max-w-2xl text-sm font-semibold">
          {problem}
        </p>
      ) : null}

      {list ? (
        <section className="flex flex-col gap-4" aria-label={list.name}>
          <div role="status" className="text-sm">
            <p className="font-bold break-words">{list.name}</p>
            <p className="text-muted-foreground mt-1">
              {[
                added ? `${cars(added)} added` : '',
                ready.length ? `${cars(ready.length)} ready to add` : '',
                wrong.length ? `${cars(wrong.length)} to put right` : '',
                list.alreadyHere ? `${cars(list.alreadyHere)} already in your inventory` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {ready.length ? (
              <button
                type="button"
                disabled={adding}
                onClick={() => void add()}
                className={dealerButton('dark', 'min-h-11 px-4')}
              >
                {adding
                  ? 'Adding…'
                  : `Add ${cars(ready.length)} as ${ready.length === 1 ? 'a draft' : 'drafts'}`}
              </button>
            ) : null}
            {added && !adding ? (
              <Link
                href={`/dealer/${dealershipId}/inventory?tab=draft` as Route}
                className={dealerButton(ready.length ? 'outline' : 'dark', 'min-h-11 px-4')}
              >
                Open your drafts
              </Link>
            ) : null}
          </div>
          <ul className="flex flex-col gap-2">
            {[...wrong, ...list.cars.filter((c) => !wrong.includes(c))].map((car) => (
              <Row key={car.row} car={car} refused={refused.get(car.row)} added={isAdded(car)} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** One row of the list: the car as Carza read it, and what is wrong with it or what it left out. */
function Row({
  car,
  refused,
  added,
}: {
  car: ListedCar;
  refused: string | undefined;
  added: boolean;
}) {
  const problems = refused && !added ? [refused] : car.problems;
  return (
    <li className="bg-card rounded-xl border px-3.5 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-bold break-words">{car.title}</p>
        <span
          className={cn(
            'shrink-0 text-xs font-bold',
            problems.length ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {added ? 'Added' : problems.length ? 'To put right' : 'Ready'}
        </span>
      </div>
      <p className="text-muted-foreground mt-0.5 text-xs break-words">
        Row {car.row}
        {car.stockNumber ? ` · Stock ${car.stockNumber}` : ''}
        {car.leftBlank.length ? ` · Left blank: ${car.leftBlank.join(', ')}` : ''}
      </p>
      {problems.map((why) => (
        <p key={why} className="mt-1 break-words">
          {why}
        </p>
      ))}
    </li>
  );
}

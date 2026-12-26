'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { InventoryCar } from '@carza/db';
import {
  INVENTORY_TABS,
  INVENTORY_TAB_LABELS,
  SALE_SOURCE_LABELS,
  formatPrice,
  inInventoryTab,
  inventoryCounts,
  listingActions,
  matchesInventorySearch,
  vehicleTitle,
  type InventoryTab,
  type ListingAction,
} from '@carza/shared';
import { ListingPhoto } from '@/components/listings/listing-photo';
import { setListingState, undoListingSale } from '@/lib/actions/dealer-inventory';
import { cn } from '@/lib/utils';
import { Blank, StatusBadge, dealerButton, dealerTab } from './ui';

const count = new Intl.NumberFormat('en-US');

/** What each button says, what it asks first (for what can't be put back as it was), and once done. */
const STATE_LABELS: Record<
  ListingAction,
  { label: string; done: string; ask?: (car: string) => string }
> = {
  publish: { label: 'Publish', done: 'Published. It’s on the Marketplace.' },
  pause: { label: 'Pause', done: 'Paused. It’s off the Marketplace until you reactivate it.' },
  resume: { label: 'Reactivate', done: 'Reactivated. It’s back on the Marketplace.' },
  delete: {
    label: 'Delete',
    done: 'Draft deleted.',
    ask: (car) => `Delete the draft for the ${car}?`,
  },
  remove: {
    label: 'Delete',
    done: 'Deleted. It’s off the Marketplace and out of your inventory.',
    ask: (car) =>
      `Delete the ${car}? It comes off the Marketplace and out of your inventory, its photos are deleted, any test drives for it are cancelled, and it can’t be brought back.`,
  },
  undoSale: {
    label: 'Undo Sale',
    done: 'Sale undone. The car is paused: reactivate it to put it back on the Marketplace.',
    ask: (car) =>
      `Undo the sale of the ${car}? The sale comes off your numbers and the car goes back to Paused.`,
  },
};

/**
 * Pause, Reactivate, Publish, Delete or Undo Sale for one car. The server checks the car is this
 * dealer's, and who may do it. `leaveTo` is where to go from the car's own page once it is deleted.
 */
export function ListingStateButton({
  listingId,
  action,
  title,
  leaveTo,
}: {
  listingId: string;
  action: ListingAction;
  title: string;
  leaveTo?: Route;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { label, done, ask } = STATE_LABELS[action];
  const deletes = action === 'delete' || action === 'remove';
  return (
    <button
      type="button"
      disabled={pending}
      className={dealerButton(action === 'publish' ? 'dark' : deletes ? 'text' : 'outline')}
      onClick={() => {
        if (ask && !window.confirm(ask(title))) return;
        startTransition(async () => {
          const result = await (action === 'undoSale'
            ? undoListingSale({ listingId })
            : setListingState({ listingId, action }));
          if (!result.ok) return void toast.error(result.error.message);
          toast.success(done);
          if (deletes && leaveTo) router.push(leaveTo);
          router.refresh();
        });
      }}
    >
      {pending ? 'Saving…' : label}
    </button>
  );
}

function CarCard({ car, dealershipId }: { car: InventoryCar; dealershipId: string }) {
  const title = vehicleTitle(car);
  const actions = listingActions(car.status);
  const edit = `/dealer/${dealershipId}/inventory/${car.id}` as Route;
  return (
    <li className="bg-card flex flex-col overflow-hidden rounded-2xl border">
      <div className="bg-muted relative aspect-[16/8.1]">
        <ListingPhoto
          path={car.coverPath}
          alt={car.coverPath ? title : ''}
          sizes="(min-width: 1280px) 360px, (min-width: 640px) 50vw, 100vw"
        />
        <div
          className={cn(
            'absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3',
            // Over a photo the stock number needs a scrim to stay readable.
            car.coverPath && 'bg-gradient-to-b from-black/55 to-transparent text-white',
          )}
        >
          <span
            className={cn(
              'text-[10px] font-bold tracking-[0.1em] uppercase',
              !car.coverPath && 'text-muted-foreground',
            )}
          >
            Carza{car.stockNumber ? ` / ${car.stockNumber}` : ''}
          </span>
          <StatusBadge status={car.status} />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-[15px] leading-snug font-bold break-words">{title}</h3>
        <p className="font-display mt-1 text-lg font-extrabold tracking-tight">
          {formatPrice(car.priceCents)}
        </p>
        <p className="text-muted-foreground mt-1.5 text-xs">
          {count.format(car.mileage)} miles <span aria-hidden>·</span> {count.format(car.views)}{' '}
          {car.views === 1 ? 'view' : 'views'}
          {car.stockNumber ? (
            <>
              {' '}
              <span aria-hidden>·</span> Stock {car.stockNumber}
            </>
          ) : null}
        </p>
        {car.sale ? (
          <p className="bg-muted text-muted-foreground mt-3 rounded-lg px-2.5 py-2 text-xs">
            {SALE_SOURCE_LABELS[car.sale.source]} · {formatPrice(car.sale.amountCents)}
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
          <Link href={edit} className={dealerButton('outline')}>
            {actions.edit ? 'Edit' : 'View'}
          </Link>
          {actions.state.map((action) => (
            <ListingStateButton key={action} listingId={car.id} action={action} title={title} />
          ))}
          {actions.recordSale ? (
            <Link href={`${edit}/sale` as Route} className={dealerButton('dark')}>
              Record Sale
            </Link>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/**
 * Manage Inventory: search by car or stock number, the Active / Paused / Past / All tabs with their
 * counts, and a card per car. Every car is real: what this dealership has added.
 */
export function InventoryList({
  dealershipId,
  cars,
  initialTab,
}: {
  dealershipId: string;
  cars: InventoryCar[];
  initialTab: InventoryTab;
}) {
  const [tab, setTab] = useState<InventoryTab>(initialTab);
  const [search, setSearch] = useState('');
  const counts = inventoryCounts(cars);
  // Drafts get a tab only when there are some.
  const tabs = INVENTORY_TABS.filter((t) => t !== 'draft' || counts.draft > 0 || tab === 'draft');
  const shown = cars.filter(
    (car) =>
      inInventoryTab(car.status, tab) &&
      matchesInventorySearch(
        {
          year: car.year,
          make: car.make,
          model: car.model,
          trim: car.trim,
          stockNumber: car.stockNumber,
        },
        search,
      ),
  );

  function choose(next: InventoryTab) {
    setTab(next);
    // Keeps the tab in the address (for reload and Back) without asking the server again.
    const url = new URL(window.location.href);
    if (next === 'active') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url);
  }

  return (
    <div className="flex flex-col gap-4">
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search inventory by car or stock number"
        aria-label="Search inventory by car or stock number"
        className="border-input bg-background placeholder:text-muted-foreground/80 focus-visible:border-foreground focus-visible:ring-foreground/10 h-12 w-full rounded-xl border px-3.5 text-base outline-none focus-visible:ring-4"
      />
      <div
        role="tablist"
        aria-label="Inventory"
        className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1"
      >
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={t === tab}
            onClick={() => choose(t)}
            className={dealerTab(t === tab)}
          >
            {INVENTORY_TAB_LABELS[t]} <span className="ml-0.5 tabular-nums">{counts[t]}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((car) => (
            <CarCard key={car.id} car={car} dealershipId={dealershipId} />
          ))}
        </ul>
      ) : (
        <Blank>
          {cars.length === 0
            ? 'No vehicles yet. Add your first one to put it on the Marketplace.'
            : search.trim()
              ? `No ${tab === 'all' ? '' : `${INVENTORY_TAB_LABELS[tab].toLowerCase()} `}vehicles match your search.`
              : `No ${INVENTORY_TAB_LABELS[tab].toLowerCase()} vehicles.`}
        </Blank>
      )}
    </div>
  );
}

'use client';

import Image from 'next/image';
import { useCallback, useRef, useState } from 'react';
import {
  BoxIcon,
  CarFrontIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  LayersIcon,
  PencilIcon,
  PlusIcon,
} from 'lucide-react';
import type { CollectionVehicle } from '@carza/db';
import {
  countLabel,
  formatCollectionValue,
  photoAngles,
  VEHICLE_ANGLE_LABELS,
  vehicleModelUrl,
} from '@carza/shared';
import { SectionRow } from '@/components/profile/section-row';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { Vehicle3D, type Vehicle3DPhase } from './vehicle-3d';
import { VehicleDialog } from './vehicle-dialog';
import { VehicleModelAdmin } from './vehicle-model-admin';

const overline = 'text-muted-foreground text-[10px] font-bold tracking-[0.105em] uppercase';

/**
 * A collection's vehicles: the featured one in a viewer that steps through its reference photos, and the
 * full list underneath. The photos are the Creator's own and always come first. Where Carza has
 * published a 3D model for the featured vehicle, "View in 3D" opens it in the photos' place; a vehicle
 * without one says its model is pending. The list underneath is photos only.
 * `ownerValues` (the owner's entries, shared or not) is only passed to the owner, who can then edit.
 * `carzaAdmin` adds the controls that attach and publish a vehicle's model, for Carza's admins.
 */
export function CollectionShowcase({
  collectionId,
  ownerId,
  vehicles,
  ownerValues,
  carzaAdmin = false,
}: {
  collectionId: string;
  ownerId: string;
  vehicles: CollectionVehicle[];
  ownerValues?: Record<string, { valueUsd: number | null; showValue: boolean }>;
  carzaAdmin?: boolean;
}) {
  const canEdit = ownerValues !== undefined;
  const [selectedId, setSelectedId] = useState(vehicles[0]?.id);
  const [step, setStep] = useState(0);
  // Where the 3D view is, and for which model: one that is replaced, removed or published while
  // someone is looking starts from its photos again, never half way through another's.
  const [view, setView] = useState<{ modelId: string; phase: Vehicle3DPhase } | null>(null);
  const featured = useRef<HTMLElement>(null);
  const touchStart = useRef(0);

  const selected = vehicles.find((v) => v.id === selectedId) ?? vehicles[0];
  const angles = selected ? photoAngles(selected.photos) : [];
  const angle = angles[step % Math.max(angles.length, 1)] ?? 'front';
  const turn = (by: number) => setStep((s) => (s + by + angles.length) % angles.length);
  // Only a model this viewer may have is ever here: the server leaves the rest out. Carza's admins
  // also get one that isn't published, to look at before it is.
  const model = selected?.model ?? null;
  const modelId = model?.id;
  const published = model?.status === 'approved';
  const phase = view && view.modelId === modelId ? view.phase : 'photos';
  const in3d = phase === 'ready';
  const setPhase = useCallback(
    (next: Vehicle3DPhase) => setView(modelId ? { modelId, phase: next } : null),
    [modelId],
  );

  function show(id: string) {
    setSelectedId(id);
    setStep(0);
    setView(null);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    featured.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  }

  // A light studio backdrop in both themes: the photos are shown whole, not cropped.
  const photoViewer = selected ? (
    <div
      className="relative flex h-[300px] touch-pan-y items-center justify-center overflow-hidden bg-[#f1f1f1] max-[340px]:h-[252px]"
      onTouchStart={(e) => {
        touchStart.current = e.touches[0]?.clientX ?? 0;
      }}
      onTouchEnd={(e) => {
        const moved = (e.changedTouches[0]?.clientX ?? 0) - touchStart.current;
        if (angles.length > 1 && Math.abs(moved) > 40) turn(moved < 0 ? 1 : -1);
      }}
    >
      <Image
        key={selected.photos[angle]}
        src={publicStorageUrl('post-photos', selected.photos[angle] ?? selected.photos.front)}
        alt={`${selected.name}, ${VEHICLE_ANGLE_LABELS[angle].long.toLowerCase()} reference photo`}
        fill
        priority
        sizes="(min-width: 640px) 608px, 100vw"
        className="object-contain"
      />
      <span className="absolute top-2.5 left-2.5 rounded-full bg-white/90 px-2.5 py-1.5 text-[10px] leading-none font-bold text-neutral-900 uppercase">
        {VEHICLE_ANGLE_LABELS[angle].long}
      </span>
      {angles.length > 1 ? (
        <>
          <button
            type="button"
            aria-label="Previous angle"
            onClick={() => turn(-1)}
            className="absolute top-1/2 left-2.5 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-white/50 bg-neutral-950/65 text-white outline-none focus-visible:ring-[3px] focus-visible:ring-white/70"
          >
            <ChevronLeftIcon className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Next angle"
            onClick={() => turn(1)}
            className="absolute top-1/2 right-2.5 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-white/50 bg-neutral-950/65 text-white outline-none focus-visible:ring-[3px] focus-visible:ring-white/70"
          >
            <ChevronRightIcon className="size-4" aria-hidden />
          </button>
          <span aria-hidden className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">
            {angles.map((a) => (
              <span
                key={a}
                className={cn(
                  'h-[5px] rounded-full',
                  a === angle ? 'w-[18px] bg-neutral-800' : 'w-[5px] bg-black/30',
                )}
              />
            ))}
          </span>
        </>
      ) : null}
    </div>
  ) : null;

  return (
    <>
      {selected ? (
        <>
          <section
            ref={featured}
            aria-label="Featured vehicle"
            className="bg-card scroll-mt-20 overflow-hidden rounded-[17px] border"
          >
            <div className="flex items-center justify-between gap-3 px-3.5 pt-3.5 pb-3">
              <div className="min-w-0">
                <p className={overline}>Featured vehicle</p>
                <p className="mt-0.5 truncate text-sm font-semibold">{selected.name}</p>
              </div>
              <span
                className={cn(
                  'shrink-0 rounded-full border leading-none',
                  published
                    ? 'px-3 py-2 text-[11px] font-medium'
                    : 'text-muted-foreground px-2.5 py-1.5 text-[9px] font-bold tracking-wide',
                )}
              >
                {published ? '3D' : '3D MODEL PENDING'}
              </span>
            </div>
            {model ? (
              <Vehicle3D
                key={model.id}
                title={selected.name}
                src={vehicleModelUrl(model.id)}
                bytes={model.bytes}
                phase={phase}
                onPhase={setPhase}
              >
                {photoViewer}
              </Vehicle3D>
            ) : (
              photoViewer
            )}
            {angles.length > 1 ? (
              <ul className="grid grid-cols-4 gap-2 px-3 py-3">
                {angles.map((a, i) => (
                  <li key={a}>
                    <button
                      type="button"
                      aria-pressed={!in3d && a === angle}
                      onClick={() => {
                        setStep(i);
                        // Choosing a photo puts the model away (a failed one keeps its "Retry").
                        if (phase !== 'error') setView(null);
                      }}
                      className={cn(
                        'focus-visible:ring-ring/50 block w-full overflow-hidden rounded-[9px] border outline-none focus-visible:ring-[3px]',
                        !in3d && a === angle ? 'border-foreground' : 'text-muted-foreground',
                      )}
                    >
                      <span className="relative block h-[47px] bg-[#eaeaea]">
                        <Image
                          src={publicStorageUrl('post-photos', selected.photos[a] ?? '')}
                          alt=""
                          fill
                          sizes="150px"
                          className="object-contain"
                        />
                      </span>
                      <span className="block py-1.5 text-[11px] leading-none">
                        {VEHICLE_ANGLE_LABELS[a].short}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="border-t px-3.5 py-3.5">
              <p className="text-sm font-semibold">
                {selected.year} {selected.name}
              </p>
              <p className="text-muted-foreground mt-0.5 text-xs">
                {published
                  ? 'Original source photos · interactive 3D model'
                  : 'Original source photos · interactive 3D asset to be uploaded'}
              </p>
            </div>
          </section>
          <p className="text-muted-foreground mt-3 flex items-start gap-2 rounded-xl border px-3 py-3 text-xs leading-relaxed">
            {published ? (
              <>
                <BoxIcon className="mt-px size-4 shrink-0" aria-hidden />
                <span>
                  The 3D model is a visual reconstruction by Carza’s design team, made from the
                  source photos. Details may differ from the car itself. The photos are the
                  originals.
                </span>
              </>
            ) : (
              <>
                <ClockIcon className="mt-px size-4 shrink-0" aria-hidden />
                <span>
                  A genuine 3D model will be added when Carza’s design team supplies the approved
                  file and a vehicle-specific completion timeframe. These are source images, not a
                  reconstructed 3D model.
                </span>
              </>
            )}
          </p>
          {carzaAdmin ? <VehicleModelAdmin vehicle={selected} ownerId={ownerId} /> : null}
        </>
      ) : (
        <div className="text-muted-foreground grid place-items-center gap-2.5 rounded-2xl border border-dashed px-3 py-6 text-center">
          <LayersIcon className="size-7" aria-hidden />
          <p className="text-foreground text-sm font-semibold">No showcase vehicles yet</p>
          <p className="text-xs">
            Add vehicles when their photos and approved models are available.
          </p>
        </div>
      )}

      <SectionRow title="Inside the collection" summary={countLabel(vehicles.length, 'vehicle')} />
      <ul className="grid grid-cols-2 gap-2.5">
        {vehicles.map((vehicle) => (
          <li key={vehicle.id} className="relative">
            <button
              type="button"
              aria-pressed={vehicle.id === selected?.id}
              onClick={() => show(vehicle.id)}
              className="bg-card hover:border-foreground/25 focus-visible:ring-ring/50 block size-full overflow-hidden rounded-[14px] border text-left transition-colors outline-none focus-visible:ring-[3px]"
            >
              <span className="relative block h-[120px] bg-[#f2f2f2]">
                <Image
                  src={publicStorageUrl('post-photos', vehicle.photos.front)}
                  alt=""
                  fill
                  sizes="(min-width: 640px) 300px, 50vw"
                  className="object-contain"
                />
              </span>
              <span className="block p-3">
                <span className="block text-sm leading-snug font-semibold break-words">
                  {vehicle.name}
                </span>
                <span className="text-muted-foreground mt-1 block text-xs">
                  {vehicle.year} ·{' '}
                  {vehicle.model?.status === 'approved'
                    ? '3D model'
                    : 'Model awaiting approved 3D file'}
                </span>
                {vehicle.publicValue ? (
                  <span className="text-muted-foreground mt-1 block text-xs">
                    {formatCollectionValue(vehicle.publicValue)} · owner-entered
                  </span>
                ) : null}
              </span>
            </button>
            {canEdit ? (
              <VehicleDialog
                collectionId={collectionId}
                vehicle={{
                  id: vehicle.id,
                  name: vehicle.name,
                  year: vehicle.year,
                  photos: vehicle.photos,
                  valueUsd: ownerValues[vehicle.id]?.valueUsd ?? null,
                  showValue: ownerValues[vehicle.id]?.showValue ?? false,
                }}
              >
                <button
                  type="button"
                  aria-label={`Edit ${vehicle.name}`}
                  className="absolute top-2 right-2 grid size-9 place-items-center rounded-full border border-white/50 bg-neutral-950/65 text-white outline-none focus-visible:ring-[3px] focus-visible:ring-white/70"
                >
                  <PencilIcon className="size-4" aria-hidden />
                </button>
              </VehicleDialog>
            ) : null}
          </li>
        ))}
        {canEdit ? (
          <li>
            <VehicleDialog collectionId={collectionId}>
              <button
                type="button"
                className="text-muted-foreground hover:border-foreground/40 focus-visible:ring-ring/50 grid size-full min-h-[180px] place-content-center justify-items-center gap-2.5 rounded-2xl border border-dashed px-3 py-6 text-center outline-none focus-visible:ring-[3px]"
              >
                <PlusIcon className="size-7" aria-hidden />
                <span className="text-foreground text-sm font-semibold">Add a vehicle</span>
                <span className="text-xs">Start the Design Team photo submission process</span>
              </button>
            </VehicleDialog>
          </li>
        ) : vehicles.length === 0 ? (
          <li className="text-muted-foreground col-span-2 grid place-items-center gap-2.5 rounded-2xl border border-dashed px-3 py-6 text-center">
            <CarFrontIcon className="size-7" aria-hidden />
            <p className="text-foreground text-sm font-semibold">Empty collection</p>
          </li>
        ) : null}
      </ul>
    </>
  );
}

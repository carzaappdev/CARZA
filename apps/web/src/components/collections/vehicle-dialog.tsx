'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { Loader2Icon, PlusIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  COLLECTION_VEHICLE_NAME_MAX,
  VEHICLE_ANGLES,
  VEHICLE_ANGLE_LABELS,
  type VehicleAngle,
  type VehiclePhotos,
} from '@carza/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import {
  addCollectionVehicle,
  removeCollectionVehicle,
  updateCollectionVehicle,
} from '@/lib/actions/collections';
import { prepareImage } from '@/lib/images';
import { publicStorageUrl } from '@/lib/storage';
import { uploadImage } from '@/lib/upload';
import { fieldClass, labelClass } from './fields';

/** What the owner's edit form starts from. `valueUsd` is their own entry, shared or not. */
export type EditableVehicle = {
  id: string;
  name: string;
  year: number;
  valueUsd: number | null;
  showValue: boolean;
  photos: VehiclePhotos;
};

type Slot = { path: string; preview: string } | null;
type Slots = Record<VehicleAngle, Slot>;

const slotsFrom = (photos?: VehiclePhotos): Slots => {
  const slot = (path: string | null | undefined): Slot =>
    path ? { path, preview: publicStorageUrl('post-photos', path) } : null;
  return {
    front: slot(photos?.front),
    side: slot(photos?.side),
    rear: slot(photos?.rear),
    top: slot(photos?.top),
  };
};

/**
 * Add a vehicle to a collection, or edit one: its name, year, a reference photo for each angle, and an
 * optional value. The trigger is whatever is passed as children.
 */
export function VehicleDialog({
  collectionId,
  vehicle,
  children,
}: {
  collectionId: string;
  vehicle?: EditableVehicle;
  children: ReactNode;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const start = () => ({
    name: vehicle?.name ?? '',
    year: vehicle ? String(vehicle.year) : '',
    valueUsd: vehicle?.valueUsd ? String(vehicle.valueUsd) : '',
    showValue: vehicle?.showValue ?? false,
  });
  const [form, setForm] = useState(start);
  const [slots, setSlots] = useState<Slots>(() => slotsFrom(vehicle?.photos));
  const [uploading, setUploading] = useState<VehicleAngle[]>([]);

  async function pick(angle: VehicleAngle, file: File | undefined) {
    if (!file) return;
    setUploading((all) => [...all, angle]);
    try {
      const image = await prepareImage(file);
      const result = await uploadImage('post-photos', image);
      if ('error' in result) throw new Error(result.error);
      setSlots((all) => ({ ...all, [angle]: { path: result.path, preview: image.previewUrl } }));
    } catch (e) {
      toast.error(
        e instanceof Error && e.message.length < 120 ? e.message : 'That photo couldn’t be used.',
      );
    } finally {
      setUploading((all) => all.filter((a) => a !== angle));
    }
  }

  function save() {
    startTransition(async () => {
      const values = {
        ...form,
        photos: {
          front: slots.front?.path ?? '',
          side: slots.side?.path ?? null,
          rear: slots.rear?.path ?? null,
          top: slots.top?.path ?? null,
        },
      };
      const result = vehicle
        ? await updateCollectionVehicle({ ...values, vehicleId: vehicle.id })
        : await addCollectionVehicle({ ...values, collectionId });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(vehicle ? 'Vehicle updated' : 'Vehicle added');
      setOpen(false);
      router.refresh();
    });
  }

  function remove() {
    if (!vehicle) return;
    if (!window.confirm('Remove this vehicle and its photos from the collection?')) return;
    startTransition(async () => {
      const result = await removeCollectionVehicle({ vehicleId: vehicle.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Vehicle removed');
      setOpen(false);
      router.refresh();
    });
  }

  const busy = pending || uploading.length > 0;
  const ready = form.name.trim() !== '' && form.year.trim() !== '' && slots.front !== null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Each opening starts from what is saved, not from an abandoned edit.
        if (next) {
          setForm(start());
          setSlots(slotsFrom(vehicle?.photos));
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <div className="flex flex-col gap-1">
          <DialogTitle>{vehicle ? 'Edit vehicle' : 'Add a vehicle'}</DialogTitle>
          <DialogDescription>
            Add a photo from each angle. They are shown as reference photos until Carza’s design
            team supplies an approved 3D model.
          </DialogDescription>
        </div>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <label className={labelClass} htmlFor={`${id}-name`}>
              Vehicle
              <input
                id={`${id}-name`}
                className={fieldClass}
                required
                maxLength={COLLECTION_VEHICLE_NAME_MAX}
                placeholder="e.g. Lamborghini Veneno"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </label>
            <label className={labelClass} htmlFor={`${id}-year`}>
              Year
              <input
                id={`${id}-year`}
                className={fieldClass}
                required
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                placeholder="2013"
                value={form.year}
                onChange={(e) => setForm((f) => ({ ...f, year: e.target.value }))}
              />
            </label>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">
              Reference photos{' '}
              <span className="text-muted-foreground font-normal">· the front photo is needed</span>
            </legend>
            <ul className="grid grid-cols-2 gap-2">
              {VEHICLE_ANGLES.map((angle) => {
                const slot = slots[angle];
                const loading = uploading.includes(angle);
                return (
                  <li key={angle} className="relative">
                    <label className="focus-within:ring-ring/50 relative flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-dashed bg-[#f1f1f1] text-neutral-600 focus-within:ring-[3px]">
                      {slot ? (
                        // eslint-disable-next-line @next/next/no-img-element -- blob preview or public storage
                        <img
                          src={slot.preview}
                          alt=""
                          className="absolute inset-0 size-full object-contain"
                        />
                      ) : loading ? (
                        <Loader2Icon className="size-5 animate-spin" aria-hidden />
                      ) : (
                        <PlusIcon className="size-5" aria-hidden />
                      )}
                      <span className="absolute bottom-1.5 left-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-neutral-900">
                        {VEHICLE_ANGLE_LABELS[angle].long}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        aria-label={`${VEHICLE_ANGLE_LABELS[angle].long} photo`}
                        disabled={loading}
                        onChange={(e) => {
                          void pick(angle, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {slot && angle !== 'front' ? (
                      <button
                        type="button"
                        aria-label={`Remove the ${VEHICLE_ANGLE_LABELS[angle].long} photo`}
                        onClick={() => setSlots((all) => ({ ...all, [angle]: null }))}
                        className="focus-visible:ring-ring/50 absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-full bg-black/60 text-white outline-none focus-visible:ring-[3px]"
                      >
                        <XIcon className="size-4" aria-hidden />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <label className={labelClass} htmlFor={`${id}-value`}>
            Vehicle value in USD (optional)
            <input
              id={`${id}-value`}
              className={fieldClass}
              inputMode="numeric"
              pattern="[0-9$,\s]*"
              placeholder="Leave blank to hide"
              value={form.valueUsd}
              onChange={(e) => setForm((f) => ({ ...f, valueUsd: e.target.value }))}
            />
          </label>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={`${id}-show`} className="text-sm font-medium">
              Show this vehicle’s value publicly
            </label>
            <Switch
              id={`${id}-show`}
              checked={form.showValue}
              onCheckedChange={(showValue) => setForm((f) => ({ ...f, showValue }))}
            />
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Values are owner-entered and are not verified Carza appraisals. The value is omitted
            entirely when you leave it blank or disable sharing.
          </p>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline" className="rounded-full">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" className="rounded-full" disabled={busy || !ready}>
              {vehicle ? 'Save changes' : 'Add vehicle'}
            </Button>
          </div>
          {vehicle ? (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="text-destructive focus-visible:ring-ring/50 self-center rounded-md px-2 py-1 text-sm font-medium outline-none hover:underline focus-visible:ring-[3px] disabled:opacity-50"
            >
              Remove vehicle
            </button>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

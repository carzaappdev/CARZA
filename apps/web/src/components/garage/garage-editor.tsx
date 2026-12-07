'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { ArrowRightIcon, CarFrontIcon, Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import type { GarageCar } from '@carza/db';
import { COVER_FRAME_DEFAULT, GARAGE_MAX_CARS, garageYears, type CoverFrame } from '@carza/shared';
import { addGarageCar, removeGarageCar } from '@/lib/actions/garage';
import { prepareImage } from '@/lib/images';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { uploadImage } from '@/lib/upload';
import { CarThumb } from './car-thumb';
import { FramePad } from './frame-pad';

export type Catalog = {
  makes: { id: number; name: string }[];
  models: { id: number; make_id: number; name: string }[];
};

const fieldClass =
  'focus-visible:ring-ring/50 h-12 w-full rounded-xl border bg-transparent px-3 text-base outline-none focus-visible:ring-[3px] disabled:opacity-50';
const labelClass = 'flex flex-col gap-1.5 text-sm font-semibold';
const optional = <span className="text-muted-foreground font-normal"> Optional</span>;

const empty = { year: '', makeId: '', modelId: '', trimLevel: '', nickname: '' };

/**
 * First-run setup: add a car to your garage. One form, no frame around it: a wide photo you can
 * position, Year and Make side by side, then Model, Trim and a nickname. `onContinue` moves setup on.
 */
export function GarageEditor({
  initial,
  catalog,
  onContinue,
}: {
  initial: GarageCar[];
  catalog: Catalog;
  onContinue: () => void;
}) {
  const [cars, setCars] = useState(initial);
  const [form, setForm] = useState(empty);
  const [photo, setPhoto] = useState<{ path: string; preview: string } | null>(null);
  const [frame, setFrame] = useState<CoverFrame>(COVER_FRAME_DEFAULT);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const years = useMemo(() => garageYears(), []);
  const models = useMemo(
    () => catalog.models.filter((m) => String(m.make_id) === form.makeId),
    [catalog.models, form.makeId],
  );
  const ready = Boolean(form.year && form.makeId && form.modelId);
  const full = cars.length >= GARAGE_MAX_CARS;

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const image = await prepareImage(file);
      const result = await uploadImage('post-photos', image);
      if ('error' in result) throw new Error(result.error);
      setPhoto({ path: result.path, preview: image.previewUrl });
      setFrame(COVER_FRAME_DEFAULT);
    } catch (e) {
      toast.error(
        e instanceof Error && e.message.length < 120 ? e.message : 'That photo couldn’t be used.',
      );
    } finally {
      setUploading(false);
    }
  }

  function addAndContinue() {
    startTransition(async () => {
      const result = await addGarageCar({
        ...form,
        photoPaths: photo ? [photo.path] : [],
        coverFrame: photo ? frame : undefined,
      });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Added to your garage');
      onContinue();
    });
  }

  function remove(car: GarageCar) {
    if (!window.confirm(`Remove the ${car.year} ${car.make} ${car.model} from your garage?`))
      return;
    startTransition(async () => {
      const result = await removeGarageCar({ carId: car.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setCars((all) => all.filter((c) => c.id !== car.id));
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {cars.length ? (
        <ul className="flex flex-col gap-2">
          {cars.map((car) => (
            <li key={car.id} className="bg-muted/50 flex items-center gap-3 rounded-xl p-2 pr-1">
              <CarThumb path={car.photoPath} className="size-14" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {car.year} {car.make} {car.model}
                </span>
                {car.nickname ? (
                  <span className="text-muted-foreground block truncate text-sm">
                    “{car.nickname}”
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                onClick={() => remove(car)}
                disabled={pending}
                aria-label={`Remove ${car.year} ${car.make} ${car.model}`}
                className="text-muted-foreground hover:text-destructive focus-visible:ring-ring/50 grid size-11 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
              >
                <Trash2Icon className="size-5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {full ? null : (
        <>
          <div className="flex flex-col gap-3">
            {photo ? (
              <FramePad src={photo.preview} frame={frame} onChange={setFrame} />
            ) : (
              <div className="bg-muted/60 text-muted-foreground flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-2xl">
                <CarFrontIcon className="size-9" aria-hidden />
                <span className="text-foreground text-sm font-semibold">
                  {cars.length ? 'Your next vehicle' : 'Your first vehicle'}
                </span>
                <span className="text-xs">Vehicle photo</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              className="focus-visible:ring-ring/50 flex h-11 items-center gap-2 self-center rounded-full border px-5 text-sm font-semibold outline-none focus-visible:ring-[3px] disabled:opacity-60"
            >
              {uploading ? (
                <Loader2Icon className="size-4 animate-spin" aria-hidden />
              ) : (
                <PlusIcon className="size-4" aria-hidden />
              )}
              {uploading ? 'Uploading…' : photo ? 'Change photo' : 'Add a car photo'}
            </button>
            <p className="text-muted-foreground -mt-1 text-center text-xs">
              {photo
                ? 'Drag the photo to position it. Your original isn’t changed.'
                : 'Optional. You can position your photo after adding it.'}
            </p>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => {
                void pickPhoto(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Year
              <select
                className={fieldClass}
                value={form.year}
                onChange={(e) => setForm((f) => ({ ...f, year: e.target.value }))}
              >
                <option value="">Select year</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Make
              <select
                className={fieldClass}
                value={form.makeId}
                onChange={(e) => setForm((f) => ({ ...f, makeId: e.target.value, modelId: '' }))}
              >
                <option value="">Select make</option>
                {catalog.makes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className={labelClass}>
            Model
            <select
              className={fieldClass}
              value={form.modelId}
              disabled={!form.makeId}
              onChange={(e) => setForm((f) => ({ ...f, modelId: e.target.value }))}
            >
              <option value="">{form.makeId ? 'Select model' : 'Select make first'}</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            <span>Trim / variant{optional}</span>
            <input
              className={fieldClass}
              value={form.trimLevel}
              maxLength={40}
              placeholder="Sport, GT, Limited…"
              onChange={(e) => setForm((f) => ({ ...f, trimLevel: e.target.value }))}
            />
          </label>
          <label className={labelClass}>
            <span>Nickname{optional}</span>
            <input
              className={fieldClass}
              value={form.nickname}
              maxLength={40}
              placeholder="Blue Steel"
              onChange={(e) => setForm((f) => ({ ...f, nickname: e.target.value }))}
            />
          </label>
          {FULL_EXPERIENCE && !cars.length ? (
            <p className="text-muted-foreground text-xs">
              Your first car becomes your Primary vehicle for Parts &amp; Services. You can change
              it any time in My Garage.
            </p>
          ) : null}
        </>
      )}

      <button
        type="button"
        disabled={pending || uploading || (!ready && !cars.length)}
        onClick={ready ? addAndContinue : onContinue}
        className="bg-foreground text-background hover:bg-foreground/90 flex h-14 items-center justify-center gap-2 rounded-full text-base font-semibold disabled:opacity-40"
      >
        {pending ? 'Saving…' : ready || !cars.length ? 'Add car & continue' : 'Continue'}
        {pending ? null : <ArrowRightIcon className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

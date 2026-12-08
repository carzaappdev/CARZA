'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition, type FormEvent } from 'react';
import { ImagePlusIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  CLOSED_ALL_WEEK,
  OPENING_DAYS,
  OPENING_DAY_LABELS,
  dealershipDetailsSchema,
  fieldErrors,
  type DealershipImageKind,
  type OpeningDay,
  type OpeningHours,
} from '@carza/shared';
import { Field, FormMessage, useFocusFirstInvalid } from '@/components/auth/fields';
import { setDealershipImage, updateDealershipDetails } from '@/lib/actions/dealer-team';
import { dealershipImageUrl } from '@/lib/dealership-image';
import { prepareImage } from '@/lib/images';
import { uploadImage } from '@/lib/upload';
import { cn } from '@/lib/utils';
import { dealerButton } from './ui';

const OPTIONAL = <span className="text-muted-foreground font-normal"> (optional)</span>;
const area =
  'border-input placeholder:text-muted-foreground/70 hover:border-foreground/40 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-2xl border bg-transparent px-4 py-3 text-base transition outline-none focus-visible:ring-4';
const time =
  'border-input focus-visible:border-foreground focus-visible:ring-foreground/10 bg-background h-11 min-w-0 rounded-xl border px-2 text-base outline-none focus-visible:ring-4 disabled:opacity-40';

type Details = {
  name: string;
  description: string;
  phone: string;
  email: string;
  website: string;
  addressLine1: string;
  addressLine2: string;
  postalCode: string;
  hours: OpeningHours | null;
};

/**
 * Dealership Settings: how buyers reach the dealership, where it is, what it says about itself and
 * when it is open. The name is not here to change: it is what CARZA approved.
 */
export function SettingsForm({
  dealershipId,
  initial,
  place,
  timeZone,
  websiteNote,
}: {
  dealershipId: string;
  initial: Details;
  /** "Austin, TX": where the saved ZIP code puts the dealership. */
  place: string;
  /** "CST (America/Chicago)": the clock the opening hours are on. */
  timeZone: string;
  /** Where the website link stands with CARZA's review. */
  websiteNote: string;
}) {
  const router = useRouter();
  const [hours, setHours] = useState<OpeningHours>(initial.hours ?? CLOSED_ALL_WEEK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const setDay = (day: OpeningDay, value: OpeningHours[OpeningDay]) =>
    setHours((current) => ({ ...current, [day]: value }));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const values = {
      ...form,
      dealershipId,
      // No day open means no hours to show at all.
      hours: OPENING_DAYS.some((day) => hours[day]) ? hours : null,
    };
    const parsed = dealershipDetailsSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await updateDealershipDetails(values);
      if (!result.ok) return setFormError(result.error.message);
      toast.success('Saved. Your public page is up to date.');
      router.refresh();
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex max-w-2xl flex-col gap-5">
      <Field
        label="Dealership name"
        name="name"
        defaultValue={initial.name}
        readOnly
        aria-readonly
        className="bg-muted/50 text-muted-foreground"
        hint="This is the name CARZA approved. Contact CARZA to change it."
      />
      <div className="flex flex-col gap-2">
        <label htmlFor="description" className="text-sm font-semibold">
          About the dealership{OPTIONAL}
        </label>
        <textarea
          id="description"
          name="description"
          rows={4}
          maxLength={2000}
          defaultValue={initial.description}
          placeholder="What you sell and what buyers can expect."
          aria-invalid={errors.description ? true : undefined}
          className={area}
        />
        {errors.description ? (
          <p className="text-destructive text-sm">{errors.description}</p>
        ) : null}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Business phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={initial.phone}
          required
          error={errors.phone}
        />
        <Field
          label="Business email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={initial.email}
          required
          error={errors.email}
        />
      </div>
      <Field
        label={<>Website{OPTIONAL}</>}
        name="website"
        type="url"
        inputMode="url"
        placeholder="https://"
        defaultValue={initial.website}
        error={errors.website}
        hint={websiteNote}
      />

      <Field
        label="Street address"
        name="addressLine1"
        autoComplete="address-line1"
        defaultValue={initial.addressLine1}
        required
        error={errors.addressLine1}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label={<>Suite or unit{OPTIONAL}</>}
          name="addressLine2"
          autoComplete="address-line2"
          defaultValue={initial.addressLine2}
          error={errors.addressLine2}
        />
        <Field
          label="ZIP code"
          name="postalCode"
          inputMode="numeric"
          autoComplete="postal-code"
          defaultValue={initial.postalCode}
          required
          error={errors.postalCode}
          hint={`Currently ${place}. The city and state follow the ZIP code.`}
        />
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1.5 text-sm font-bold">Opening hours</legend>
        <p className="text-muted-foreground text-xs">
          Your dealership’s local time: {timeZone}. Untick a day you’re closed.
        </p>
        <ul className="flex flex-col gap-2">
          {OPENING_DAYS.map((day) => {
            const span = hours[day];
            const label = OPENING_DAY_LABELS[day];
            return (
              <li
                key={day}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 sm:grid-cols-[150px_minmax(0,1fr)]"
              >
                <label className="flex items-center gap-2.5 text-sm font-semibold">
                  <input
                    type="checkbox"
                    className="accent-foreground size-[18px]"
                    checked={span !== null}
                    onChange={(e) =>
                      setDay(day, e.target.checked ? { open: '09:00', close: '18:00' } : null)
                    }
                  />
                  {label}
                </label>
                {span ? (
                  <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                    <input
                      type="time"
                      aria-label={`${label} opens`}
                      value={span.open}
                      onChange={(e) => setDay(day, { ...span, open: e.target.value })}
                      className={time}
                    />
                    <span className="text-muted-foreground text-sm">to</span>
                    <input
                      type="time"
                      aria-label={`${label} closes`}
                      value={span.close}
                      onChange={(e) => setDay(day, { ...span, close: e.target.value })}
                      className={time}
                    />
                  </div>
                ) : (
                  <span className="text-muted-foreground text-sm">Closed</span>
                )}
              </li>
            );
          })}
        </ul>
        {errors.hours ? (
          <p role="alert" className="text-destructive text-sm">
            {errors.hours}
          </p>
        ) : null}
      </fieldset>

      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <button
        type="submit"
        disabled={pending}
        className={dealerButton('dark', 'min-h-11 self-start px-4')}
      >
        {pending ? 'Saving…' : 'Save Changes'}
      </button>
    </form>
  );
}

const IMAGE: Record<
  DealershipImageKind,
  { label: string; button: string; edge: number; hint: string }
> = {
  cover: {
    label: 'Cover image',
    button: 'Cover Image',
    edge: 1600,
    hint: 'A wide photo of your showroom or lot, shown across the top of your public page.',
  },
  logo: { label: 'Logo', button: 'Logo', edge: 512, hint: 'Shown beside your dealership’s name.' },
};

/**
 * The dealership's logo or cover image: pick a photo, it is shrunk in the browser, uploaded to the
 * dealership's own folder and put in use. The server only lets the owner and admins write there.
 */
export function DealershipImage({
  dealershipId,
  kind,
  path,
}: {
  dealershipId: string;
  kind: DealershipImageKind;
  path: string | null;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { label, button, edge, hint } = IMAGE[kind];

  async function save(next: string | null, done: string) {
    const result = await setDealershipImage({ dealershipId, kind, path: next });
    if (!result.ok) return setError(result.error.message);
    toast.success(done);
    router.refresh();
  }

  async function onPick(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const image = await prepareImage(file, edge);
      const uploaded = await uploadImage(
        { bucket: 'dealership-logos', targetId: dealershipId },
        image,
      );
      URL.revokeObjectURL(image.previewUrl);
      if ('error' in uploaded) setError(uploaded.error);
      else await save(uploaded.path, `${label} updated.`);
    } catch {
      setError('That photo couldn’t be read. Try a JPEG or PNG.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div
        className={cn(
          'bg-muted relative overflow-hidden border',
          kind === 'cover' ? 'aspect-[16/6] w-full rounded-2xl' : 'size-24 rounded-2xl',
        )}
      >
        {path ? (
          <Image
            src={dealershipImageUrl(path)}
            alt={`Current ${label.toLowerCase()}`}
            fill
            sizes={kind === 'cover' ? '(min-width: 768px) 672px, 100vw' : '96px'}
            className="object-cover"
          />
        ) : (
          <span className="text-muted-foreground absolute inset-0 grid place-items-center text-xs">
            No {label.toLowerCase()} yet
          </span>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{hint}</p>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label={`Choose a ${label.toLowerCase()}`}
        onChange={(e) => void onPick(e.target.files?.[0])}
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy}
          className={dealerButton('outline')}
          onClick={() => input.current?.click()}
        >
          <ImagePlusIcon className="size-4" aria-hidden />
          {busy ? 'Uploading…' : path ? `Change ${button}` : `Add ${button}`}
        </button>
        {path ? (
          <button
            type="button"
            disabled={busy}
            className={dealerButton('text')}
            onClick={() => {
              setBusy(true);
              void save(null, `${label} removed.`).finally(() => setBusy(false));
            }}
          >
            Remove
          </button>
        ) : null}
      </div>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}

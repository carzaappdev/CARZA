import type { ReactNode } from 'react';
import { PART_CATEGORIES, PART_CATEGORY_LABELS, SERVICE_CATEGORIES } from '@carza/shared';
import { cn } from '@/lib/utils';

export type Choice = { value: string; title: string; subtitle?: string };

/** The services a shop can offer, as boxes to tick. */
export const SERVICE_CHOICES: Choice[] = SERVICE_CATEGORIES.map((s) => ({
  value: s.slug,
  title: s.title,
  subtitle: s.subtitle,
}));

/** The kinds of part a parts business can sell, as boxes to tick. */
export const PART_CHOICES: Choice[] = PART_CATEGORIES.map((c) => ({
  value: c,
  title: PART_CATEGORY_LABELS[c],
}));

/** The ticked boxes of a CategoryChecks: several share the one name. */
export const checkedCategories = (form: FormData) =>
  form.getAll('categories').filter((v): v is string => typeof v === 'string');

/** What a shop offers or sells, one box per choice, as the field `categories`. */
export function CategoryChecks({
  legend,
  legendWeight = 'font-bold',
  choices,
  checked,
  error,
  columns = false,
}: {
  legend: ReactNode;
  legendWeight?: 'font-bold' | 'font-semibold';
  choices: readonly Choice[];
  checked: readonly string[];
  error?: string;
  /** Two columns from small screens up. */
  columns?: boolean;
}) {
  const boxes = choices.map((choice) => (
    <label key={choice.value} className="flex items-start gap-3 text-sm leading-relaxed">
      <input
        type="checkbox"
        name="categories"
        value={choice.value}
        defaultChecked={checked.includes(choice.value)}
        aria-invalid={error ? true : undefined}
        className="accent-foreground mt-0.5 size-5 shrink-0"
      />
      <span>
        <span className="font-semibold">{choice.title}</span>
        {choice.subtitle ? (
          <span className="text-muted-foreground"> · {choice.subtitle}</span>
        ) : null}
      </span>
    </label>
  ));
  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={error ? 'categories-error' : undefined}
    >
      <legend className={cn('mb-2 text-sm', legendWeight)}>{legend}</legend>
      {columns ? <div className="grid gap-2 sm:grid-cols-2">{boxes}</div> : boxes}
      {error ? (
        <p id="categories-error" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

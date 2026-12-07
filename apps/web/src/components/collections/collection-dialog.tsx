'use client';

import type { ReactNode } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { COLLECTION_DESCRIPTION_MAX, COLLECTION_NAME_MAX } from '@carza/shared';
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
import { createCollection, deleteCollection, updateCollection } from '@/lib/actions/collections';
import { fieldClass, labelClass } from './fields';

/** What the owner's edit form starts from. `valueUsd` is their own entry, shared or not. */
export type EditableCollection = {
  id: string;
  name: string;
  description: string | null;
  valueUsd: number | null;
  showValue: boolean;
};

/**
 * New collection, or edit one. The trigger is whatever is passed as children. Leaving the dialog after
 * deleting goes to `afterDelete` (the collection's own page no longer exists).
 */
export function CollectionDialog({
  collection,
  afterDelete,
  children,
}: {
  collection?: EditableCollection;
  afterDelete?: Route;
  children: ReactNode;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const start = () => ({
    name: collection?.name ?? '',
    description: collection?.description ?? '',
    valueUsd: collection?.valueUsd ? String(collection.valueUsd) : '',
    showValue: collection?.showValue ?? false,
  });
  const [form, setForm] = useState(start);

  function save() {
    startTransition(async () => {
      const result = collection
        ? await updateCollection({ ...form, collectionId: collection.id })
        : await createCollection(form);
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(collection ? 'Collection updated' : 'Collection created');
      setOpen(false);
      router.refresh();
    });
  }

  function remove() {
    if (!collection) return;
    if (!window.confirm('Delete this collection, its vehicles and their photos?')) return;
    startTransition(async () => {
      const result = await deleteCollection({ collectionId: collection.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Collection deleted');
      setOpen(false);
      if (afterDelete) router.push(afterDelete);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Each opening starts from what is saved, not from an abandoned edit.
        if (next) setForm(start());
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <div className="flex flex-col gap-1">
          <DialogTitle>{collection ? 'Edit collection' : 'New collection'}</DialogTitle>
          <DialogDescription>
            Collection names appear on your public Creator profile.
          </DialogDescription>
        </div>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className={labelClass} htmlFor={`${id}-name`}>
            Collection name
            <input
              id={`${id}-name`}
              className={fieldClass}
              required
              maxLength={COLLECTION_NAME_MAX}
              placeholder="e.g. The Veneno Collection"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
          <label className={labelClass} htmlFor={`${id}-description`}>
            Description (optional)
            <textarea
              id={`${id}-description`}
              className={`${fieldClass} h-auto min-h-[88px] resize-y py-2.5`}
              maxLength={COLLECTION_DESCRIPTION_MAX}
              placeholder="Describe your collection"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </label>
          <label className={labelClass} htmlFor={`${id}-value`}>
            Collection value in USD (optional)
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
              Show collection value publicly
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
            <Button type="submit" className="rounded-full" disabled={pending || !form.name.trim()}>
              {collection ? 'Save changes' : 'Create collection'}
            </Button>
          </div>
          {collection ? (
            <button
              type="button"
              onClick={remove}
              disabled={pending}
              className="text-destructive focus-visible:ring-ring/50 self-center rounded-md px-2 py-1 text-sm font-medium outline-none hover:underline focus-visible:ring-[3px] disabled:opacity-50"
            >
              Delete collection
            </button>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

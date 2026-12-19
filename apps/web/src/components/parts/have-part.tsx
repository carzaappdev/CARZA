'use client';

import { useState, useTransition } from 'react';
import { CheckIcon, WrenchIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { PartCategory } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { addGarageMod } from '@/lib/actions/garage';

/**
 * "I have this", as My Garage offers it on a part that fits: puts the part on the build list of the
 * car the Parts screens are looking at. Once it is there, says so instead.
 */
export function HavePart({
  carId,
  category,
  name,
  onBuild,
}: {
  carId: string;
  category: PartCategory;
  /** The part as a build names it: "<brand> <name>". */
  name: string;
  onBuild: boolean;
}) {
  const [have, setHave] = useState(onBuild);
  const [pending, startTransition] = useTransition();

  if (have) {
    return (
      <p className="text-muted-foreground inline-flex h-10 items-center gap-1.5 text-sm font-semibold">
        <CheckIcon className="size-4" aria-hidden /> On your build
      </p>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      className="rounded-full"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await addGarageMod({ carId, category, name });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          setHave(true);
          toast.success('Added to your build');
        })
      }
    >
      <WrenchIcon /> I have this
    </Button>
  );
}

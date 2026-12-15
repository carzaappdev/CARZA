'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CollectionVehicle } from '@carza/db';
import {
  isGlb,
  VEHICLE_MODEL,
  VEHICLE_MODEL_STATUS_LABELS,
  vehicleModelPath,
  type ActionResult,
  type VehicleModelStatus,
} from '@carza/shared';
import { Button } from '@/components/ui/button';
import {
  attachVehicleModel,
  removeVehicleModel,
  setVehicleModelStatus,
} from '@/lib/actions/vehicle-models';
import { createClient } from '@/lib/supabase/browser';

const ABOUT: Record<VehicleModelStatus | 'none', string> = {
  none: 'Upload the .glb file from Carza’s design team (up to 50 MB). It stays private until you publish it.',
  pending: 'Only Carza admins can open it. Check it with “View in 3D” above, then publish it.',
  approved: 'Everyone who can see this vehicle can open it.',
  withdrawn: 'Taken back: only Carza admins can open it.',
};

/**
 * For Carza's admins, under a collection's featured vehicle: its 3D model. Carza supplies the model (a
 * Creator doesn't upload one), so this is where its file is attached, looked at, published, taken back
 * or removed. The file goes straight from here to the private model store, which takes it from Carza's
 * admins only; the server and the database check who asks at every step.
 */
export function VehicleModelAdmin({
  vehicle,
  ownerId,
}: {
  vehicle: Pick<CollectionVehicle, 'id' | 'name' | 'model'>;
  ownerId: string;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { model } = vehicle;

  async function run(doing: string, done: string, action: () => Promise<ActionResult<null>>) {
    setBusy(doing);
    const result = await action();
    setBusy(null);
    if (!result.ok) return void toast.error(result.error.message);
    toast.success(done);
    router.refresh();
  }

  async function upload(file: File) {
    if (file.size > VEHICLE_MODEL.maxBytes) return void toast.error('A model can be up to 50 MB.');
    if (!isGlb(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) {
      return void toast.error('That isn’t a .glb model file.');
    }
    await run('Uploading…', 'Model attached. Publish it when it looks right.', async () => {
      const modelId = crypto.randomUUID();
      const path = vehicleModelPath(ownerId, modelId);
      const store = createClient().storage.from(VEHICLE_MODEL.bucket);
      const { error } = await store.upload(path, file, {
        contentType: VEHICLE_MODEL.contentType,
        cacheControl: '3600',
      });
      if (error) {
        return {
          ok: false,
          error: { code: 'INTERNAL', message: 'The upload didn’t finish. Try again.' },
        };
      }
      const result = await attachVehicleModel({ vehicleId: vehicle.id, modelId });
      // Not attached: the file would be left with nothing pointing to it.
      if (!result.ok) await store.remove([path]);
      return result;
    });
  }

  return (
    <section
      aria-label="3D model, Carza admin"
      className="mt-3 rounded-xl border border-dashed px-3.5 py-3"
    >
      <p className="text-muted-foreground text-[10px] font-bold tracking-[0.105em] uppercase">
        Carza admin · 3D model
      </p>
      <p className="mt-1 text-sm font-semibold">
        {model ? VEHICLE_MODEL_STATUS_LABELS[model.status] : 'No model yet'}
      </p>
      <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
        {ABOUT[model?.status ?? 'none']}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input
          ref={picker}
          type="file"
          accept=".glb,model/gltf-binary"
          hidden
          aria-label={`3D model file for ${vehicle.name}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!!busy}
          onClick={() => {
            if (
              model?.status === 'approved' &&
              !window.confirm(
                'Replace the published model? The new file waits for approval, so 3D comes off this vehicle until you publish it.',
              )
            )
              return;
            picker.current?.click();
          }}
        >
          {busy ?? (model ? 'Replace file' : 'Upload .glb')}
        </Button>
        {model && model.status !== 'approved' ? (
          <Button
            type="button"
            size="sm"
            disabled={!!busy}
            onClick={() =>
              run('Publishing…', 'Published.', () =>
                setVehicleModelStatus({ vehicleId: vehicle.id, status: 'approved' }),
              )
            }
          >
            Publish
          </Button>
        ) : null}
        {model?.status === 'approved' ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!!busy}
            onClick={() =>
              run('Withdrawing…', 'Withdrawn. Photos only now.', () =>
                setVehicleModelStatus({ vehicleId: vehicle.id, status: 'withdrawn' }),
              )
            }
          >
            Withdraw
          </Button>
        ) : null}
        {model ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!!busy}
            className="text-destructive"
            onClick={() => {
              if (!window.confirm(`Remove the 3D model from ${vehicle.name}? Its file is deleted.`))
                return;
              void run('Removing…', 'Model removed.', () =>
                removeVehicleModel({ vehicleId: vehicle.id }),
              );
            }}
          >
            Remove
          </Button>
        ) : null}
      </div>
    </section>
  );
}

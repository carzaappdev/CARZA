'use server';

import { revalidatePath } from 'next/cache';
import {
  attachVehicleModelSchema,
  fail,
  ok,
  VEHICLE_MODEL,
  vehicleModelIdSchema,
  vehicleModelStatusSchema,
  type ActionResult,
} from '@carza/shared';
import { getUser, isAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

// A collection vehicle's 3D model: Carza's admins only. Everything here runs as the admin who is signed
// in. The database's functions and the model bucket's policies refuse anyone else, so none of it needs
// the secret key, and none of it can be reached by skipping these checks.

function modelError(action: string, error: { code: string }, userId: string): ActionResult<never> {
  if (error.code === 'P0002') {
    return fail('NOT_FOUND', 'That model isn’t there any more. Reload to see what is.');
  }
  if (error.code === '42501') return fail('FORBIDDEN', 'Only Carza admins can do that.');
  console.error(`${action} failed`, { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t save that. Try again.');
}

// A model shows on its collection's page, whichever collection that is.
const revalidateModels = () => revalidatePath('/collections/[id]', 'page');

/**
 * Attaches the file an admin has just uploaded (under `modelId`, in the vehicle owner's folder) to a
 * vehicle. It waits there, seen by Carza's admins only, until one of them publishes it. A vehicle has
 * one model: this replaces any it had.
 */
export async function attachVehicleModel(input: unknown): Promise<ActionResult<null>> {
  const parsed = attachVehicleModelSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can do that.');

  const { vehicleId, modelId } = parsed.data;
  const supabase = await createClient();
  const { data: replaced, error } = await supabase.rpc('admin_attach_vehicle_model', {
    p_vehicle_id: vehicleId,
    p_model_id: modelId,
  });
  if (error) {
    if (error.code === 'P0002') {
      return fail('NOT_FOUND', 'The vehicle, or the uploaded file, isn’t there. Upload it again.');
    }
    return modelError('attachVehicleModel', error, user.id);
  }
  // The file of the model this one replaced. A file is kept under its model's id, so the same id
  // back means the same file was attached again: that one stays.
  if (replaced && !replaced.endsWith(`/${modelId}.glb`)) {
    const { error: removeError } = await supabase.storage
      .from(VEHICLE_MODEL.bucket)
      .remove([replaced]);
    if (removeError) {
      console.error('attachVehicleModel: old file left behind', {
        path: replaced,
        userId: user.id,
      });
    }
  }
  revalidateModels();
  return ok(null);
}

/**
 * Publishes a model, so everyone who can see its vehicle can open it, or takes it back. By the
 * model's own id: the one the admin looked at, whatever the vehicle has had attached since.
 */
export async function setVehicleModelStatus(input: unknown): Promise<ActionResult<null>> {
  const parsed = vehicleModelStatusSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can do that.');

  const { modelId, status } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('admin_set_vehicle_model_status', { p_model_id: modelId, p_status: status });
  if (error) return modelError('setVehicleModelStatus', error, user.id);
  revalidateModels();
  return ok(null);
}

/** Detaches a model and deletes its file. Its vehicle and the vehicle's photos stay as they are. */
export async function removeVehicleModel(input: unknown): Promise<ActionResult<null>> {
  const parsed = vehicleModelIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can do that.');

  const supabase = await createClient();
  const { data: path, error } = await supabase.rpc('admin_remove_vehicle_model', {
    p_model_id: parsed.data.modelId,
  });
  if (error) return modelError('removeVehicleModel', error, user.id);
  const { error: removeError } = await supabase.storage.from(VEHICLE_MODEL.bucket).remove([path]);
  if (removeError) console.error('removeVehicleModel: file left behind', { path, userId: user.id });
  revalidateModels();
  return ok(null);
}

import type { Route } from 'next';
import { getGarage } from '@carza/db';
import { primaryCar } from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/** Where the site serves Carza's own picture of a part it sells itself (`parts.photo`). */
export const partPhoto = (file: string) => `/catalog/${file}`;

/**
 * Which vehicle a Parts screen is looking at. It opens on the signed-in person's Primary
 * vehicle. `?car=<id>` or `?car=all` picks another for this visit only: it lives in the URL, is only ever
 * honoured for a car in their own garage, and never changes which car is Primary.
 */
export async function partsVehicle(pick: string | string[] | undefined) {
  const user = await getUser();
  const supabase = await createClient();
  const garage = user ? await getGarage(supabase, user.id) : [];
  const primary = primaryCar(garage, user?.user_metadata.primary_car_id);
  const car = pick === 'all' ? null : (garage.find((c) => c.id === pick) ?? primary);
  /** Keeps a temporary pick while moving between Parts screens. */
  const carry = pick === 'all' ? '?car=all' : car && car.id !== primary?.id ? `?car=${car.id}` : '';
  const to = (path: string) => `${path}${carry}` as Route;
  return { user, supabase, garage, primary, car, to };
}

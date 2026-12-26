import 'server-only';
import { clearImageCopies } from '@/lib/image-copies';
import { emptyFolder } from '@/lib/stored-files';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * The photos of a car go with it: every file in its folder, what the listing says about them, and their
 * resized copies. Only for a car that the person asking has just removed or deleted themselves: from then
 * on its photos are closed to every session, so this takes the server's own key. The car is gone already,
 * so what couldn't be deleted is logged and the action goes on.
 */
export async function deleteListingPhotos(listingId: string) {
  const admin = createAdminClient();
  // The database takes an id in capitals too. The folder has the one name.
  const files = admin && (await emptyFolder(admin, 'listing-photos', listingId.toLowerCase()));
  if (!files) return void console.error('deleteListingPhotos: files left behind', { listingId });
  const { error } = await admin.from('listing_photos').delete().eq('listing_id', listingId);
  if (error)
    console.error('deleteListingPhotos: rows left behind', { listingId, code: error.code });
  await clearImageCopies(files);
}

// Limits enforced by the database / storage buckets. Keep in sync with supabase/migrations.
export const LIMITS = {
  listingPhotosMax: 30,
  listingPhotoMaxBytes: 10 * 1024 * 1024,
  // A member's own cars for sale at one time (Mahdy, 2026-12-14). Drafts and paused cars count; sold
  // and removed ones don't. The listings trigger enforces it.
  privateListingsMax: 5,
  avatarMaxBytes: 2 * 1024 * 1024,
  logoMaxBytes: 2 * 1024 * 1024,
  imageMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  messageMaxLength: 4000,
  /** Why Carza suspended a member, in an admin's words. */
  suspensionReasonMaxLength: 500,
  /** People one post, reel or event is sent to at a time (`share_in_messages` holds the same). */
  shareMaxPeople: 10,
  postMaxLength: 500,
  postPhotosMax: 4,
  feedPageSize: 20,
  // Reels are stored and played as uploaded (no transcoding), so the limits are what a phone records:
  // 3 minutes and 1 GB (the owner's call, 2026-12-10; 60 seconds and 50 MB before, the cap of Supabase's
  // free plan). The reels bucket, the reels table and Supabase's global file size limit (Storage
  // settings, per project) must allow the same.
  reelMaxBytes: 1024 * 1024 * 1024,
  reelMaxSeconds: 180,
  reelCaptionMaxLength: 300,
  reelPageSize: 8,
  /** Reels shown in the grid on a profile (newest first). */
  profileReelGrid: 30,
  videoMimeTypes: ['video/mp4', 'video/quicktime', 'video/webm'],
  // A service shop's portfolio: photos and videos of its work, in the shop's own order (the table
  // caps the count). A photo is a listing photo's size; a video follows a reel's rules.
  shopPortfolioMax: 24,
  // Photos a parts business adds to one part it has priced (the owner, 2026-12-16). The database's
  // functions hold the same number.
  partPhotosMax: 4,
  listingDescriptionMaxLength: 5000,
  // Cars in one imported list, and how many of them go to the server at a time.
  importCarsMax: 500,
  importCarsBatch: 25,
  searchRadiusMilesMax: 500,
  searchPageSizeMax: 48,
} as const;

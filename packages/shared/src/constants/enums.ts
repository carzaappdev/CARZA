// Mirrors the Postgres enums (supabase/migrations). Order matters where noted.
// packages/db/src/enums.test.ts fails CI if these drift from the database.

export const APP_ROLES = ['user', 'admin'] as const;
/** Lowest → highest privilege. */
export const DEALER_ROLES = ['staff', 'admin', 'owner'] as const;
export const VERIFICATION_STATUSES = [
  'pending',
  'verified',
  'rejected',
  'suspended',
  'needs_info',
] as const;
/** What a service shop can be listed under: the six sections of Marketplace → Services. */
export const SERVICE_CATEGORY_SLUGS = [
  'mechanics',
  'auto-body',
  'detailing',
  'tires-wheels',
  'tint-wraps',
  'towing',
] as const;
/** Roughly how many vehicles a dealership can hold (not acreage). `online` has no lot. */
export const DEALER_LOT_SIZES = [
  '1-10',
  '11-25',
  '26-50',
  '51-100',
  '101-250',
  '251+',
  'online',
] as const;
export const LISTING_STATUSES = [
  'draft',
  'active',
  'pending',
  'sold',
  'removed',
  'paused',
] as const;
export const LISTING_CONDITIONS = ['new', 'used', 'certified'] as const;
/** Where a dealer's car sold: through Carza, or some other way. */
export const SALE_SOURCES = ['carza', 'elsewhere'] as const;
export const BODY_STYLES = [
  'sedan',
  'coupe',
  'hatchback',
  'wagon',
  'convertible',
  'suv',
  'crossover',
  'pickup',
  'minivan',
  'van',
  'other',
] as const;
export const DRIVETRAINS = ['fwd', 'rwd', 'awd', '4wd'] as const;
export const TRANSMISSIONS = ['automatic', 'manual', 'cvt', 'dct'] as const;
export const FUEL_TYPES = [
  'gasoline',
  'diesel',
  'hybrid',
  'plug_in_hybrid',
  'electric',
  'flex',
  'other',
] as const;
/** Where a buyer's inquiry stands with the dealership. */
export const LEAD_STATUSES = ['new', 'in_progress', 'won', 'lost'] as const;
// Offers on cars are switched off (Mahdy, 2026-12-12). The database still has the type, so the list
// stays to mirror it until the tables go.
export const OFFER_STATUSES = [
  'open',
  'countered',
  'accepted',
  'declined',
  'withdrawn',
  'closed',
  'completed',
] as const;
export const TEST_DRIVE_STATUSES = [
  'requested',
  'confirmed',
  'declined',
  'cancelled',
  'completed',
] as const;
export const NOTIFICATION_TYPES = [
  'new_message',
  'test_drive_requested',
  'test_drive_confirmed',
  'test_drive_declined',
  'test_drive_cancelled',
  'dealership_verified',
  'dealership_rejected',
  'dealership_invite',
  'new_follower',
  'post_like',
  'post_reply',
  'mention',
  'reel_like',
  'reel_comment',
  'event_rsvp',
  'event_reminder',
  'event_cancelled',
  'event_updated',
  'dealership_needs_info',
  'dealership_suspended',
  'offer_received',
  'offer_accepted',
  'offer_countered',
  'offer_declined',
  'offer_withdrawn',
  // Carza's decision on a service shop or a parts shop (`data.kind` says which).
  'shop_approved',
  'shop_needs_info',
  'shop_declined',
  'shop_suspended',
  // Someone invited you to a private event.
  'event_invite',
  // A member reported something: for Carza's admins.
  'report_received',
  // A business applied, added its documents or answered what Carza asked: for Carza's admins.
  'application_received',
  // Someone asked for an intimate image to be taken down: for Carza's admins.
  'removal_requested',
] as const;
export const REPORT_TARGETS = [
  'listing',
  'user',
  'message',
  'dealership',
  'post',
  'reel',
  'event',
  'service_shop',
  'parts_shop',
  'part_review',
] as const;
export const REPORT_REASONS = [
  'scam',
  'spam',
  'offensive',
  'misleading',
  'stolen',
  'other',
] as const;
export const REPORT_STATUSES = ['open', 'reviewing', 'resolved', 'dismissed'] as const;
/**
 * The verified badge on a profile picture: `official` is the official Carza account's (white),
 * `verified` a member's (blue). Only Carza gives either one; there is nothing to apply for.
 */
export const PROFILE_BADGES = ['official', 'verified'] as const;
/** What a member can send to people they follow; it arrives in Messages (Mahdy, 2026-12-22). */
export const SHARED_KINDS = ['post', 'reel', 'event'] as const;

export type AppRole = (typeof APP_ROLES)[number];
export type DealerRole = (typeof DEALER_ROLES)[number];
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type DealerLotSize = (typeof DEALER_LOT_SIZES)[number];
export type ServiceCategorySlug = (typeof SERVICE_CATEGORY_SLUGS)[number];
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export type ListingCondition = (typeof LISTING_CONDITIONS)[number];
export type SaleSource = (typeof SALE_SOURCES)[number];
export type BodyStyle = (typeof BODY_STYLES)[number];
export type Drivetrain = (typeof DRIVETRAINS)[number];
export type Transmission = (typeof TRANSMISSIONS)[number];
export type FuelType = (typeof FUEL_TYPES)[number];
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export type TestDriveStatus = (typeof TEST_DRIVE_STATUSES)[number];
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export type ReportTarget = (typeof REPORT_TARGETS)[number];
export type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type ProfileBadge = (typeof PROFILE_BADGES)[number];
export type SharedKind = (typeof SHARED_KINDS)[number];

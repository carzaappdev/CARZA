-- New enum values for Dealer Tools. They get a migration of their own because Postgres refuses to use an
-- enum value in the transaction that adds it; the dealer migrations that follow use them.
-- Purely additive: no existing row or deployed code refers to these values.

-- A dealership application Carza has sent back for more information.
alter type public.verification_status add value if not exists 'needs_info';

-- A listing its dealer has taken off the Marketplace for now (not sold, not removed).
alter type public.listing_status add value if not exists 'paused';

alter type public.notification_type add value if not exists 'dealership_needs_info';
alter type public.notification_type add value if not exists 'dealership_suspended';
alter type public.notification_type add value if not exists 'offer_received';
alter type public.notification_type add value if not exists 'offer_accepted';
alter type public.notification_type add value if not exists 'offer_countered';
alter type public.notification_type add value if not exists 'offer_declined';
alter type public.notification_type add value if not exists 'offer_withdrawn';

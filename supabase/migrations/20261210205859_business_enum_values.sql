-- New enum values for the Service login (the owner, 2026-12-10). They get a migration of their own
-- because Postgres refuses to use an enum value in the transaction that adds it; the service
-- migrations that follow use them.
-- Purely additive: no existing row or deployed code refers to these values.

-- Carza's decision on a service shop (and, later, a parts shop). `data.kind` says which. They are
-- not the dealership_* types: those open Dealer Tools, and a shop is not a dealer.
alter type public.notification_type add value if not exists 'shop_approved';
alter type public.notification_type add value if not exists 'shop_needs_info';
alter type public.notification_type add value if not exists 'shop_declined';
alter type public.notification_type add value if not exists 'shop_suspended';

-- A service shop's listing can be reported, like a car listing or a dealership.
alter type public.report_target add value if not exists 'service_shop';

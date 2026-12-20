-- A member invited to a private event is told (20261220204213_private_events.sql). A new enum value can't be
-- used in the transaction that adds it, so it comes first, on its own.
alter type public.notification_type add value if not exists 'event_invite';

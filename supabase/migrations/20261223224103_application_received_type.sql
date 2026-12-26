-- Carza's admins are told when a business applies (20261223224105_application_alerts.sql). A new enum value
-- can't be used in the transaction that adds it, so it comes first, on its own.
alter type public.notification_type add value if not exists 'application_received';

-- Carza's admins are told when a member reports something (20261223190500_report_alerts.sql). A new enum value
-- can't be used in the transaction that adds it, so it comes first, on its own.
alter type public.notification_type add value if not exists 'report_received';

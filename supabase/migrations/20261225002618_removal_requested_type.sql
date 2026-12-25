-- Carza's admins are told when someone asks for an intimate image to be taken down (the migration after
-- this one). A new enum value can't be used in the transaction that adds it, so it comes first, on its own.
alter type public.notification_type add value if not exists 'removal_requested';

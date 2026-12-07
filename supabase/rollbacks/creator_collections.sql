-- ROLLBACK for supabase/migrations/20261207092000_creator_collections.sql. Not a migration: the
-- Supabase CLI ignores this folder. Run it by hand, and only with the owner's OK.
--
-- It removes exactly what that migration created and nothing else: two tables (with their policies,
-- triggers and indexes), five functions, one column and two rate-limit settings rows. Existing data is
-- untouched. Anything made since with the feature is lost: collections, their vehicles and Creator
-- approvals. Photos already uploaded stay in storage.
--
-- Tested on a local database inside a transaction: afterwards none of the migration's objects remain
-- and every profile row is still there.
begin;

-- Tables first: their policies depend on private.is_creator().
drop table if exists public.collection_vehicles;
drop table if exists public.collections;

drop function if exists public.my_collection_values(uuid);
drop function if exists private.collection_vehicles_before_insert();
drop function if exists private.collections_before_insert();
drop function if exists public.set_creator(uuid, boolean);
drop function if exists private.is_creator(uuid);

delete from private.rate_limit_buckets where bucket in ('collection_add', 'collection_vehicle_add');

alter table public.profiles drop column if exists creator_at;

-- So the migration can be applied again later.
delete from supabase_migrations.schema_migrations where name = 'creator_collections';

commit;

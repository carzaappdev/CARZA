-- A business's email address is for its own team and for Carza, not for the public. No page shows
-- it to anyone else, but every column of public.dealerships has been readable through the API by
-- anyone, because the table was granted whole (20261024223806_dealerships.sql): the email, and who
-- created the business, of every business Carza has approved.
--
-- This migration adds the way the team and Carza read the email. Purely additive: nothing that is
-- live changes. The column grants are taken away in a later migration, once the app that is
-- deployed no longer reads the column itself (the deployed code has to keep working after a
-- migration runs).
create function public.dealership_email(p_dealership_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.email
  from public.dealerships d
  where d.id = p_dealership_id
    -- Anyone on the business's team, whatever it does (cars, service, parts), and Carza's admins.
    and (private.is_dealership_member(p_dealership_id) or (select private.is_admin()));
$$;

revoke all on function public.dealership_email(uuid) from public, anon;
grant execute on function public.dealership_email(uuid) to authenticated;

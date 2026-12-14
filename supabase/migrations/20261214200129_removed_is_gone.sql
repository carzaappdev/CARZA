-- What Carza removes, and what a member deletes, is really gone.
--
-- 1. When Carza takes down a post, a reel or an event, its row went but its photos and video stayed
--    in a public bucket, reachable by anyone who had the address: only the member whose folder they
--    are in could remove them (the app said so itself: "those files are orphaned until a cleanup job
--    exists"). Carza's admins may now see and remove files in the two buckets that hold members'
--    posts, event covers and reels, so the app can remove them as the admin who took the thing down.
--    Avatars, listings and businesses' files are not part of this.
create policy "Carza admins see the files of what they take down" on storage.objects
  for select to authenticated
  using (bucket_id in ('post-photos', 'reels') and (select private.is_admin()));

create policy "Carza admins delete the files of what they take down" on storage.objects
  for delete to authenticated
  using (bucket_id in ('post-photos', 'reels') and (select private.is_admin()));

-- 2. Deleting an account left three things behind that only named the member: the record of each
--    email Carza sent to their address (kept with the address, for good), their place on the launch
--    waitlist, and which reels they had watched (that table has no link to profiles, so nothing
--    cleared it). They go with the account now. Everything else already went with the profile.
--    As before, only the signed-in member can call this, for their own account.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid;
  -- By account, and by address: an email sent to the address before it had an account (an
  -- invitation, say) has no account on it.
  delete from public.email_log e where e.user_id = v_uid or e.to_address = v_email;
  delete from public.waitlist_signups w where w.email = v_email;
  delete from private.reel_views v where v.viewer = v_uid;
  delete from auth.users where id = v_uid;
end;
$$;

-- 3. Who looked at which car on which day is only kept to count a member once a day. Nothing reads a
--    row after its day, and they were never cleared. Rows older than two days now go every night,
--    as the daily look-ups of a seller's phone number already do.
select cron.schedule(
  'prune-listing-viewers',
  '23 4 * * *',
  $$delete from private.listing_viewers where day < current_date - 2$$
);

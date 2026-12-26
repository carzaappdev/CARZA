-- What Carza takes down is out of reach, and what a member deletes is gone.
--
-- 1. A private place for the files of what Carza takes down. When Carza removed a post, a reel or an
--    event, its row went but its photos and video stayed in a public bucket, reachable by anyone who
--    had the address (the app said so itself: "those files are orphaned until a cleanup job exists").
--    The app now moves them here as it takes the thing down, under the report's id. Kept, not
--    destroyed: what was reported may be evidence, and the law can ask for some of it to be preserved.
--    No policies: nothing reaches this bucket through the API but the server's own key. Nobody's
--    session, an admin's included, gains any new right over anyone's files.
insert into storage.buckets (id, name, public) values ('removed-content', 'removed-content', false)
on conflict (id) do update set public = false;

-- 2. Deleting an account left three things behind that only named the member: the record of each
--    email Carza sent them (kept with the address, for good), their place on the launch waitlist,
--    and which reels they had watched (that table has no link to profiles, so nothing cleared it).
--    They go with the account now. Two kinds of email record stay: one that says the address
--    bounced or reported Carza's email as spam (so that Carza does not write to it again: it keeps
--    the address and nothing else, the account's id is cleared by the foreign key), and one that
--    belongs to another account. Everything else already went with the profile.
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
  -- Theirs by account, or sent to their address with no account on it (an invitation, say).
  delete from public.email_log e
  where (e.user_id = v_uid or (e.user_id is null and e.to_address = v_email))
    and e.status not in ('bounced', 'complained');
  delete from public.waitlist_signups w where w.email = v_email;
  delete from private.reel_views v where v.viewer = v_uid;
  delete from auth.users where id = v_uid;
end;
$$;

create index reel_views_viewer_idx on private.reel_views (viewer);

-- 3. Who looked at which car on which day is only kept to count a member once a day. Nothing reads a
--    row after its day, and they were never cleared. Rows older than two days now go every night.
select cron.schedule(
  'prune-listing-viewers',
  '23 4 * * *',
  $$delete from private.listing_viewers where day < current_date - 2$$
);

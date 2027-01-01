-- Alerts on the Carza iPhone app. An iPhone is a device like a browser is, so it is a row of
-- push_subscriptions and every rule about devices covers it: who sees it, who removes it, the 10 newest
-- a member keeps, moving to whoever signs in, and signing out everywhere. Its address is the one Apple
-- takes its alerts at. The two keys belong to web push, where the push service must not be able to read an
-- alert; Apple's service has none, so an iPhone has no keys and a browser always has both.
-- No browser has an address there, and no iPhone has the app yet.
delete from public.push_subscriptions where endpoint like 'https://api.push.apple.com/%';
alter table public.push_subscriptions
  alter column p256dh drop not null,
  alter column auth drop not null,
  add constraint push_subscriptions_keys_check check (
    case
      when endpoint ~ '^https://api\.push\.apple\.com/3/device/[0-9a-f]{64,200}$'
        then p256dh is null and auth is null
      else p256dh is not null and auth is not null
    end
  );

-- As it was (20261223092551_access_rules_first_accounts_marketplace.sql), but the keys can be left out.
create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text default null,
  p_auth text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (v_user, p_endpoint, p_p256dh, p_auth)
  on conflict (md5(endpoint)) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();

  delete from public.push_subscriptions
  where user_id = v_user
    and id not in (
      select id from public.push_subscriptions where user_id = v_user order by created_at desc limit 10
    );
end;
$$;

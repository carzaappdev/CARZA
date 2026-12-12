-- People choose their @username when they join (Mahdy, 2026-12-12). Until now the sign-up made one up
-- from the display name ("sam_3fa9c2"), and it could only be changed afterwards in Settings.
--
--   * username_available(): whether a username can be had: well formed, not reserved, not taken. The
--     Join form asks before it creates the account, signed out, so anyone may call it. It tells them
--     nothing a profile's own page does not: usernames are public.
--   * The sign-up trigger takes the username the person asked for when it is one they can have, and
--     makes one up as before when it is not: none asked for (Google), malformed, reserved, or taken,
--     even in the same moment. A sign-up never fails over a username.
--
-- One username per account, and no two accounts with the same one, are already the table's rules
-- (profiles.username is not null and unique). Nothing else changes. Additive.

create function public.username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_username ~ '^[a-z0-9_]{3,30}$'
      and not private.is_reserved_username(p_username)
      and not exists (select 1 from public.profiles p where p.username = p_username),
    false
  );
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display_name text;
  v_base text;
  -- What the person asked for on the Join form. It arrives with the sign-up request, so it is checked
  -- here like any other input.
  v_username text := lower(btrim(new.raw_user_meta_data ->> 'username'));
  v_constraint text;
begin
  -- Name from the sign-up form (display_name) or from Google/Apple (full_name / name).
  -- Never derived from the email address, which would leak it publicly.
  v_display_name := left(btrim(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    'Carza member'
  )), 60);

  v_base := left(regexp_replace(lower(v_display_name), '[^a-z0-9]+', '', 'g'), 20);
  if char_length(v_base) < 3 then
    v_base := 'member';
  end if;

  if not public.username_available(v_username) then
    v_username := null;
  end if;

  -- The chosen username first, then made-up ones. Each try stands alone, so a username someone else
  -- takes in the same moment costs a try, not the sign-up.
  for attempt in 1..20 loop
    if v_username is null then
      v_username := v_base || '_' || substr(md5(random()::text), 1, 6);
    end if;
    begin
      insert into public.profiles (id, username, display_name) values (new.id, v_username, v_display_name);
      insert into public.profile_private (user_id) values (new.id);
      return new;
    exception when unique_violation then
      -- Only a username is worth another try: one someone else has, or one Carza keeps for itself
      -- (that refusal names no constraint). Any other clash is a fault, and must be seen as one.
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint not in ('profiles_username_key', '') then
        raise;
      end if;
      v_username := null;
    end;
  end loop;
  raise exception 'No free username found for a new account';
end;
$$;

-- Dealer team and dealership details.
--
-- Team: invitations already exist (a random token whose hash is stored, tied to one email address,
-- good for seven days, usable once, sent only by an approved dealership's owner or admins). This adds
-- what was missing around them:
--   * an invitation can only be accepted into an APPROVED dealership (a pending one has no team yet);
--   * the invited person can see which dealership invited them before accepting;
--   * someone already on the team isn't invited again;
--   * joining, role changes, removals and every invitation are written to the dealership's audit log
--     (readable by its owner and admins, and by Carza).
--
-- Details: opening hours and a cover image, which the dealership's owner and admins can edit along
-- with the contact details and address they could already change. Every edit is already recorded by
-- the dealerships_audit trigger, with the old and new values.
--
-- Additive, except that accept_dealership_invitation() becomes stricter.

-- ---------------------------------------------------------------------------
-- Opening hours and cover image
-- ---------------------------------------------------------------------------

-- {"mon": {"open": "09:00", "close": "18:00"}, "sun": null, ...}: a day is either closed (null, or
-- left out) or has an opening and a later closing time, in the dealership's own time zone.
create function private.is_valid_opening_hours(p_hours jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_hours) = 'object'
    and not exists (
      select 1 from jsonb_each(p_hours) as day (key, value)
      where day.key not in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')
        or not (
          jsonb_typeof(day.value) = 'null'
          or (
            jsonb_typeof(day.value) = 'object'
            and (select count(*) from jsonb_object_keys(day.value)) = 2
            and coalesce(day.value ->> 'open', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
            and coalesce(day.value ->> 'close', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
            and day.value ->> 'open' < day.value ->> 'close'
          )
        )
    );
$$;

-- Left executable (like is_valid_timezone): a check constraint runs as whoever writes the row. The
-- private schema isn't served by the API, so this can't be called from outside.

alter table public.dealerships
  add column opening_hours jsonb
    check (opening_hours is null or private.is_valid_opening_hours(opening_hours)),
  -- In the dealership-logos bucket, inside the dealership's own folder (like logo_path).
  add column cover_path text
    check (
      char_length(cover_path) <= 300
      and cover_path like id::text || '/%'
      and position('..' in cover_path) = 0
    );

-- The policy "Dealership admins update their dealership" already limits who; this adds what.
grant update (opening_hours, cover_path) on public.dealerships to authenticated;

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------

-- Same checks as before, plus: not for someone who is already on the team.
create or replace function public.create_dealership_invitation(
  p_dealership_id uuid,
  p_email text,
  p_role public.dealer_role default 'staff'
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_email text := lower(btrim(p_email));
begin
  if not private.can_act_for_dealership(p_dealership_id, 'admin') then
    raise exception 'Only dealership owners and admins can invite' using errcode = '42501';
  end if;
  if p_role = 'owner' then
    raise exception 'Invite as admin, then transfer ownership' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.dealership_members m
    join auth.users u on u.id = m.user_id
    where m.dealership_id = p_dealership_id and lower(u.email) = v_email
  ) then
    raise exception 'That person is already on your team.' using errcode = 'P0001';
  end if;
  perform private.enforce_rate_limit('invite_send');

  -- Replace any previous open invite for the same email: the old link stops working.
  delete from public.dealership_invitations
  where dealership_id = p_dealership_id and email = v_email and accepted_at is null;

  insert into public.dealership_invitations (dealership_id, email, role, invited_by, token_hash)
  values (p_dealership_id, v_email, p_role, auth.uid(), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'));

  return v_token;
end;
$$;

-- What an invitation is for, shown to whoever holds the link before they accept: the dealership, the
-- role, and a hint of the address it was sent to (so they sign in with the right account). Nothing for
-- a link that is wrong, used, expired or revoked, or whose dealership is no longer approved.
create function public.preview_dealership_invitation(p_token text)
returns table (
  dealership_name text, role public.dealer_role, email_hint text, expires_at timestamptz,
  timezone text
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.name, i.role,
    -- "da***@lakeside.example"
    left(split_part(i.email, '@', 1), 2) || '***@' || split_part(i.email, '@', 2),
    -- The dealership's time zone, so the page names the expiry day as the inviter sees it.
    i.expires_at, d.timezone
  from public.dealership_invitations i
  join public.dealerships d on d.id = i.dealership_id
  where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and i.accepted_at is null
    and i.expires_at > now()
    and d.verification_status = 'verified';
$$;

revoke all on function public.preview_dealership_invitation(text) from public;
grant execute on function public.preview_dealership_invitation(text) to anon, authenticated;

-- As before, but only into an approved dealership.
create or replace function public.accept_dealership_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_invite public.dealership_invitations;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;

  select i.* into v_invite from public.dealership_invitations i
  join public.dealerships d on d.id = i.dealership_id
  where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and i.accepted_at is null
    and i.expires_at > now()
    and d.verification_status = 'verified'
  for update of i;

  -- Same error for "no such token" and "wrong account" so tokens can't be probed.
  if v_invite.id is null or v_email is null or v_invite.email <> v_email then
    raise exception 'This invitation is invalid or has expired.' using errcode = 'P0001';
  end if;

  insert into public.dealership_members (dealership_id, user_id, role)
  values (v_invite.dealership_id, v_uid, v_invite.role)
  on conflict (dealership_id, user_id) do nothing;

  update public.dealership_invitations set accepted_at = now() where id = v_invite.id;
  return v_invite.dealership_id;
end;
$$;

-- The token's hash never needs to leave the database, so it no longer can: the team screen reads the
-- rest (who was invited, as what, until when).
revoke select on public.dealership_invitations from authenticated;
grant select (id, dealership_id, email, role, invited_by, expires_at, accepted_at, created_at)
  on public.dealership_invitations to authenticated;

-- Reading and revoking invitations are for the dealership's owner and admins while it is approved (as
-- inviting is): a suspended dealership's admins no longer see who was invited.
drop policy "Dealership admins see invitations" on public.dealership_invitations;
create policy "Dealership admins see invitations" on public.dealership_invitations
  for select to authenticated using (private.can_act_for_dealership(dealership_id, 'admin'));

drop policy "Dealership admins revoke invitations" on public.dealership_invitations;
create policy "Dealership admins revoke invitations" on public.dealership_invitations
  for delete to authenticated using (private.can_act_for_dealership(dealership_id, 'admin'));

-- ---------------------------------------------------------------------------
-- The record: who joined, whose role changed, who was removed, and every invitation
-- ---------------------------------------------------------------------------

create function private.role_label(p_role public.dealer_role)
returns text
language sql
immutable
set search_path = ''
as $$
  select initcap(p_role::text);
$$;

revoke all on function private.role_label(public.dealer_role) from public;

create function private.dealership_members_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.dealership_members := coalesce(new, old);
  v_name text;
begin
  -- Not when the whole dealership is being deleted: its log goes with it.
  if not exists (select 1 from public.dealerships d where d.id = v_row.dealership_id) then
    return null;
  end if;
  v_name := coalesce(
    (select p.display_name from public.profiles p where p.id = v_row.user_id), 'A former member'
  );

  if tg_op = 'INSERT' then
    perform private.audit(
      new.dealership_id, 'member.joined', 'member', new.user_id, v_name || ' joined the team',
      private.role_label(new.role), jsonb_build_object('role', new.role)
    );
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      perform private.audit(
        new.dealership_id, 'member.role_changed', 'member', new.user_id,
        v_name || ' is now ' || private.role_label(new.role),
        'Was ' || private.role_label(old.role),
        jsonb_build_object('old', old.role, 'new', new.role)
      );
    end if;
  else
    perform private.audit(
      old.dealership_id, 'member.removed', 'member', old.user_id,
      v_name || case when old.user_id = auth.uid() then ' left the team' else ' was removed from the team' end,
      private.role_label(old.role), jsonb_build_object('role', old.role)
    );
  end if;
  return null;
end;
$$;

create trigger dealership_members_audit
  after insert or update or delete on public.dealership_members
  for each row execute function private.dealership_members_audit();

create function private.dealership_invitations_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.dealership_invitations := coalesce(new, old);
  v_detail text := v_row.email || ' · ' || private.role_label(v_row.role);
begin
  if not exists (select 1 from public.dealerships d where d.id = v_row.dealership_id) then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.audit(new.dealership_id, 'invitation.sent', 'invitation', new.id, 'Invitation sent', v_detail);
  elsif tg_op = 'UPDATE' then
    if old.accepted_at is null and new.accepted_at is not null then
      perform private.audit(
        new.dealership_id, 'invitation.accepted', 'invitation', new.id, 'Invitation accepted', v_detail
      );
    end if;
  elsif old.accepted_at is null then
    perform private.audit(
      old.dealership_id, 'invitation.revoked', 'invitation', old.id,
      case when old.expires_at <= now() then 'Expired invitation removed' else 'Invitation revoked' end,
      v_detail
    );
  end if;
  return null;
end;
$$;

create trigger dealership_invitations_audit
  after insert or update or delete on public.dealership_invitations
  for each row execute function private.dealership_invitations_audit();

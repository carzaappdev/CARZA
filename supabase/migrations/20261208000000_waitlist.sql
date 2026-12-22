-- Founding member waitlist for the "Coming Soon" screen (COMING_SOON_ENABLED). Anyone can join without an
-- account; only admins can read the list. Purely additive: nothing existing changes.

create table public.waitlist_signups (
  id uuid primary key default gen_random_uuid(),
  -- Stored trimmed and lowercased, so the unique constraint catches "A@x.com " and "a@x.com".
  email text not null unique check (
    email = lower(btrim(email))
    and char_length(email) <= 254
    and email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+\.[^@[:space:][:cntrl:]]{2,}$'
  ),
  first_name text check (char_length(first_name) between 1 and 60 and first_name !~ '[[:cntrl:]]'),
  source text not null default 'coming-soon' check (source ~ '^[a-z0-9-]{1,40}$'),
  -- A keyed hash of the sender's network address, only for the per-sender limit. Never the address itself.
  sender_hash text not null check (sender_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create index waitlist_signups_created_idx on public.waitlist_signups (created_at desc);
create index waitlist_signups_sender_idx on public.waitlist_signups (sender_hash, created_at desc);

alter table public.waitlist_signups enable row level security;

revoke all on public.waitlist_signups from anon, authenticated;
grant select (id, email, first_name, source, created_at) on public.waitlist_signups to authenticated;

create policy "Admins read the waitlist" on public.waitlist_signups
  for select to authenticated using ((select private.is_admin()));
-- No insert/update/delete policies: signups come in through join_waitlist only.

-- Join the waitlist. Returns 'joined' for a new email and 'exists' for one already on the list (nothing
-- changes then, so a repeat can't overwrite someone's name). Callable only with the server's secret key,
-- because the limit is keyed on the sender's network address, which only the server knows: 10 new
-- signups an hour per sender. Repeats of an email already on the list don't count toward it.
create function public.join_waitlist(
  p_email text,
  p_first_name text,
  p_source text,
  p_sender_hash text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_name text := nullif(btrim(p_first_name), '');
begin
  if exists (select 1 from public.waitlist_signups w where w.email = v_email) then
    return 'exists';
  end if;

  -- One sender at a time, so parallel requests can't all slip under the limit.
  perform pg_advisory_xact_lock(hashtext('waitlist:' || p_sender_hash));
  if (
    select count(*) from public.waitlist_signups w
    where w.sender_hash = p_sender_hash and w.created_at > now() - interval '1 hour'
  ) >= 10 then
    raise exception 'Too many signups' using errcode = 'CZ429';
  end if;

  insert into public.waitlist_signups (email, first_name, source, sender_hash)
  values (v_email, v_name, coalesce(nullif(p_source, ''), 'coming-soon'), p_sender_hash)
  on conflict (email) do nothing;
  return case when found then 'joined' else 'exists' end;
end;
$$;

revoke all on function public.join_waitlist(text, text, text, text) from public, anon, authenticated;
grant execute on function public.join_waitlist(text, text, text, text) to service_role;

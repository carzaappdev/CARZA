-- A record of who agreed to Carza's Terms, when, and to which version of them (Mahdy, 2026-12-25). Nothing
-- was kept before: joining asks for the agreement, and the account existing was all there was to show for it.
-- Purely additive: the app that is live today sends no version, and joining with it works as before.

-- Give up, with nothing changed, if something else holds the profiles for two seconds. Then run it again.
set local lock_timeout = '2s';

create table public.legal_agreements (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- The date of the texts agreed to (LEGAL_VERSION in the app).
  version text not null check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and version >= '2026-12-25'),
  agreed_at timestamptz not null default now(),
  primary key (user_id, version)
);

alter table public.legal_agreements enable row level security;
create policy "Members read what they agreed to" on public.legal_agreements
  for select to authenticated using (user_id = (select auth.uid()));
-- Nobody agrees for someone else, or to texts that don't exist yet.
create policy "Members agree for themselves" on public.legal_agreements
  for insert to authenticated with check (
    user_id = (select auth.uid()) and version <= to_char(now() + interval '1 day', 'YYYY-MM-DD')
  );
-- When it happened is the database's to say, and a record is never changed or taken back.
revoke all on public.legal_agreements from anon, authenticated;
grant select, insert (version) on public.legal_agreements to authenticated;

-- Joining with an email: the form can't be sent without agreeing, and says to which version. That arrives
-- with the sign-up, so it is checked like any other input, and it never stands in the way of joining.
-- (With Google or Apple the app records it when they come back: /auth/callback.)
create function private.record_agreement_at_joining()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.legal_agreements (user_id, version)
  select u.id, u.raw_user_meta_data ->> 'agreed_to'
  from auth.users u
  where u.id = new.id
    and u.raw_user_meta_data ->> 'agreed_to' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    and u.raw_user_meta_data ->> 'agreed_to'
      between '2026-12-25' and to_char(now() + interval '1 day', 'YYYY-MM-DD');
  return new;
end;
$$;
revoke all on function private.record_agreement_at_joining() from public, anon, authenticated;

create trigger profiles_record_agreement after insert on public.profiles
  for each row execute function private.record_agreement_at_joining();

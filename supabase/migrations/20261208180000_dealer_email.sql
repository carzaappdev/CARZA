-- Email for Dealer Tools and the Marketplace.
--
-- What gets an email: a dealership's team invitations (sent by the app to the invited address), and
-- the notifications a person would want to know about away from the app: Carza's decision on their
-- dealership, a buyer's first message and a dealer's reply, test drives, and offers.
--
-- How it is delivered: the same hook that asks the app to deliver a push (see the web push migration)
-- now also fires for these notifications when the person has no device to push to. The app claims the
-- notification once (emailed_at), so nothing is emailed twice however often the route is called, and
-- records every attempt in email_log.
--
-- Nothing here sends anything by itself: the app's mail adapter does, and until a provider key and a
-- verified sending domain are configured it only records what it would have sent.
--
-- Additive.

-- Set once, by the app's secret-key client, when the email for a notification has been handled.
alter table public.notifications add column emailed_at timestamptz;

-- The off switch for activity emails (messages, test drives, offers). Invitations and Carza's
-- decisions about a dealership are always sent: they are about the account itself.
alter table public.profile_private add column email_off boolean not null default false;
grant update (email_off) on public.profile_private to authenticated;

-- ---------------------------------------------------------------------------
-- email_log: every email the app tried to send, and what became of it.
-- ---------------------------------------------------------------------------
-- No message body is kept, and never an invitation link: only who, what kind, and the outcome. Written
-- and read with the server's secret key; Carza admins can read it to look into a delivery problem.
create table public.email_log (
  id uuid primary key default gen_random_uuid(),
  -- Which template: 'dealer_invitation', or the notification type it was sent for.
  kind text not null check (kind ~ '^[a-z_]{3,40}$'),
  to_address text not null check (to_address = lower(to_address) and char_length(to_address) <= 254),
  user_id uuid references public.profiles (id) on delete set null,
  dealership_id uuid references public.dealerships (id) on delete set null,
  notification_id uuid references public.notifications (id) on delete set null,
  -- Emails about the same thing share a key, so a busy conversation doesn't mean an email a message.
  dedupe_key text check (char_length(dedupe_key) <= 120),
  subject text not null check (char_length(subject) between 1 and 200),
  status text not null default 'queued' check (
    status in (
      'queued',     -- about to be handed to the provider
      'sent',       -- the provider accepted it
      'logged',     -- no provider configured: recorded, not sent
      'failed',     -- the provider refused it or could not be reached
      'skipped',    -- not sent on purpose (rate limit, bounced address, preference)
      'bounced',    -- the provider later reported it undeliverable
      'complained'  -- the recipient marked it as spam
    )
  ),
  provider text check (provider in ('resend', 'mock')),
  provider_id text check (char_length(provider_id) <= 100),
  attempts smallint not null default 0 check (attempts between 0 and 10),
  last_error text check (char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- One email per notification.
create unique index email_log_notification_uniq on public.email_log (notification_id)
  where notification_id is not null;
create index email_log_to_idx on public.email_log (to_address, created_at desc);
create index email_log_provider_idx on public.email_log (provider_id) where provider_id is not null;
create index email_log_dedupe_idx on public.email_log (dedupe_key, created_at desc)
  where dedupe_key is not null;
create index email_log_user_idx on public.email_log (user_id);
create index email_log_dealership_idx on public.email_log (dealership_id);

alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated;
grant select on public.email_log to authenticated;

create policy "Carza admins read the email log" on public.email_log
  for select to authenticated using ((select private.is_admin()));
-- No write policies: only the server's secret key writes here.

-- ---------------------------------------------------------------------------
-- Dispatch hook: also for notifications that get an email
-- ---------------------------------------------------------------------------
create function private.is_email_notification(p_type public.notification_type, p_data jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_type::text in (
      'dealership_verified', 'dealership_needs_info', 'dealership_rejected', 'dealership_suspended',
      'test_drive_requested', 'test_drive_confirmed', 'test_drive_declined', 'test_drive_cancelled',
      'offer_received', 'offer_accepted', 'offer_countered', 'offer_declined', 'offer_withdrawn'
    )
    -- Messages: only a buyer's conversation with a dealership, never direct messages between members.
    or (p_type::text = 'new_message' and p_data ->> 'dealership_id' is not null);
$$;

revoke all on function private.is_email_notification(public.notification_type, jsonb) from public;

create or replace function private.dispatch_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_push boolean;
begin
  v_push := exists (select 1 from public.push_subscriptions s where s.user_id = new.user_id)
    and not exists (
      select 1 from public.profile_private p
      where p.user_id = new.user_id and new.type = any (p.push_muted)
    );
  if not v_push and not private.is_email_notification(new.type, new.data) then
    return null;
  end if;

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_dispatch_url';
  if v_url is null then
    return null;
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('notification_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 5000
  );
  return null;
exception when others then
  -- A push or an email is a nice-to-have; never lose the in-app notification over it.
  raise warning 'dispatch_push failed: %', sqlerrm;
  return null;
end;
$$;

revoke all on function private.dispatch_push() from public, anon, authenticated;

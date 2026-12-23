-- Report alerts (Mahdy, 2026-12-23): a report is a notification for every Carza admin except one who
-- made it: in the app, on the devices they turned alerts on for, and by email (one an hour at most).
--
-- One alert for each reason a thing is reported for, until its reports are closed: a mild report must
-- not keep a serious one quiet. It names the kind of thing and the reason, and never who reported it or
-- what it says.
-- Purely additive: the app that is live today doesn't know the type, and leaves it alone.
create function private.notify_on_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.reports r
    where r.status in ('open', 'reviewing')
      and r.target_type = new.target_type and r.target_id = new.target_id
      and r.reason = new.reason
      and r.id <> new.id
  ) then
    return null;
  end if;
  perform private.notify(
    p.id,
    'report_received',
    jsonb_build_object('target_type', new.target_type, 'reason', new.reason)
  )
  from public.profiles p
  where p.role = 'admin' and p.id is distinct from new.reporter_id;
  return null;
end;
$$;

create trigger reports_after_insert after insert on public.reports
  for each row execute function private.notify_on_report();

revoke all on function private.notify_on_report() from public, anon, authenticated;

-- Report alerts are emailed too. As it was (20261210205906_service_shops.sql), with the new type.
create or replace function private.is_email_notification(p_type public.notification_type, p_data jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_type::text in (
      'dealership_verified', 'dealership_needs_info', 'dealership_rejected', 'dealership_suspended',
      'shop_approved', 'shop_needs_info', 'shop_declined', 'shop_suspended',
      'test_drive_requested', 'test_drive_confirmed', 'test_drive_declined', 'test_drive_cancelled',
      'offer_received', 'offer_accepted', 'offer_countered', 'offer_declined', 'offer_withdrawn',
      'report_received'
    )
    -- Messages: only a member's conversation with a business, never direct messages between members.
    or (p_type::text = 'new_message' and p_data ->> 'dealership_id' is not null);
$$;

-- The app looks for an email about reports in the last hour before it sends one. Reports that arrive
-- together look together, so the log takes one an hour whatever they find.
create unique index email_log_report_hour_uniq on public.email_log
  (to_address, date_trunc('hour', created_at at time zone 'utc'))
  where dedupe_key = 'report_received' and status in ('queued', 'sent', 'logged');

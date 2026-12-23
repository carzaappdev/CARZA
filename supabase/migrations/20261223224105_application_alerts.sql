-- Application alerts (Mahdy, 2026-12-23): a dealership, a service shop or a parts shop that applies, or
-- that answers what Carza asked about its application, is a notification for every Carza admin except one
-- who sent it: in the app, on the devices they turned alerts on for, and by email (one an hour at most).
-- Until now an application waited until somebody looked.
--
-- Every application already leaves a line in the business's record when it arrives and when it comes
-- back, whichever way it was sent, so the alert hangs on that. A change made while Carza is still
-- looking (application.updated) is no news, and makes none. A dealership's first document is: Carza
-- can't approve one without, and it comes after the application. An admin who hasn't opened the last
-- alert about that dealership yet gets no second one for it.
-- Purely additive: the app that is live today doesn't know the type, and leaves it alone.
create function private.notify_on_application()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_document boolean := new.action = 'application.document_added';
  -- On a document's line, the kind is the document's.
  v_kind text := case when not v_document then new.data ->> 'kind' end;
begin
  if v_document and (
    (select count(*) from public.dealer_documents x where x.dealership_id = new.dealership_id) > 1
    or not exists (
      select 1 from public.dealerships d
      where d.id = new.dealership_id and d.verification_status = 'pending'
    )
  ) then
    return null;
  end if;

  perform private.notify(
    p.id,
    'application_received',
    jsonb_strip_nulls(jsonb_build_object(
      'dealership_id', new.dealership_id,
      -- A shop's own name, which can differ from its business's.
      'dealership_name', coalesce(
        case v_kind
          when 'service' then (select s.name from public.service_shops s where s.dealership_id = new.dealership_id)
          when 'parts' then (select s.name from public.parts_shops s where s.dealership_id = new.dealership_id)
        end,
        (select d.name from public.dealerships d where d.id = new.dealership_id)
      ),
      'kind', v_kind,
      'step', case new.action
        when 'application.submitted' then 'applied'
        when 'application.resubmitted' then 'answered'
        else 'documents'
      end
    ))
  )
  from public.profiles p
  where p.role = 'admin' and p.id is distinct from new.actor_id
    and not (v_document and exists (
      select 1 from public.notifications n
      where n.user_id = p.id and n.type = 'application_received' and n.read_at is null
        and n.data ->> 'dealership_id' = new.dealership_id::text
    ));
  return null;
end;
$$;

create trigger dealership_audit_log_application_alert after insert on public.dealership_audit_log
  for each row when (
    new.action in ('application.submitted', 'application.resubmitted', 'application.document_added')
  )
  execute function private.notify_on_application();

revoke all on function private.notify_on_application() from public, anon, authenticated;

-- Application alerts are emailed too. As it was (20261223190500_report_alerts.sql), with the new type.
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
      'report_received', 'application_received'
    )
    -- Messages: only a member's conversation with a business, never direct messages between members.
    or (p_type::text = 'new_message' and p_data ->> 'dealership_id' is not null);
$$;

-- One email an hour about applications too, however many arrive together (email_log_report_hour_uniq).
create unique index email_log_application_hour_uniq on public.email_log
  (to_address, date_trunc('hour', created_at at time zone 'utc'))
  where dedupe_key = 'application_received' and status in ('queued', 'sent', 'logged');

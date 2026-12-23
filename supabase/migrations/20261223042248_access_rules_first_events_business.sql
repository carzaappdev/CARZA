-- A read of a private row checks the access rule before the contents of its private columns, for a private
-- event (its details and what is said there) and for a business's applications, documents, activity and
-- staff invitations, as it does for messages (20261222215934_access_rules_first.sql). Who may read what
-- stays the same: each policy below lets through every row the policies already there allow, and those
-- still decide.

-- Give up after two seconds with nothing changed if something else holds one of these tables, and run it
-- again.
set local lock_timeout = '2s';

-- The checks count as the cheapest condition there is. `create or replace function` puts the cost back to
-- the default: give it again there. Each is one flat query, because a function that calls another costs
-- ten times as much a row.
create function private.is_me(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
cost 0.0001
as $$
  select p_user_id = auth.uid();
$$;

-- The viewer's own event or post, or an event they can see. A row that is being added is their own.
create function private.sees_event(p_event_id uuid, p_owner_id uuid, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true
  where p_owner_id = p_viewer
    or exists (
      select 1 from public.events e
      where e.id = p_event_id
        and (
          not e.is_private
          or e.host_id = p_viewer
          or exists (
            select 1 from public.event_invites i where i.event_id = e.id and i.user_id = p_viewer
          )
        )
    );
$$;

create function private.works_at(p_dealership_id uuid, p_min_role public.dealer_role, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true
  from public.dealership_members m
  where m.dealership_id = p_dealership_id and m.user_id = p_viewer and m.role >= p_min_role;
$$;

-- The same kinds of entry as in private.can_read_audit_entry are for the owner and admins only.
create function private.sees_activity(p_dealership_id uuid, p_entity_type text, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true
  from public.dealership_members m
  where m.dealership_id = p_dealership_id
    and m.user_id = p_viewer
    and (
      m.role >= 'admin'
      or p_entity_type not in (
        'dealership', 'application', 'document', 'member', 'invitation', 'service_shop', 'parts_shop'
      )
    );
$$;

revoke all on function private.is_me(uuid), private.sees_event(uuid, uuid, uuid),
  private.works_at(uuid, public.dealer_role, uuid), private.sees_activity(uuid, text, uuid) from public;
grant execute on function private.sees_event(uuid, uuid, uuid) to anon, authenticated;
grant execute on function private.is_me(uuid), private.works_at(uuid, public.dealer_role, uuid),
  private.sees_activity(uuid, text, uuid) to authenticated;

-- No command is named, so updates and deletes start with them too. `is not null` has the planner expect
-- most rows to pass, as they do, so the app's own reads keep the plans they have.
create policy "Posts in an event are only for people who can see the event" on public.posts
  as restrictive to anon, authenticated
  using (
    coalesce(event_id, thread_event_id) is null
    or (select private.is_admin())
    or private.sees_event(coalesce(event_id, thread_event_id), author_id, (select auth.uid())) is not null
  );
create policy "A private event is only for its host, its guests and Carza" on public.events
  as restrictive to anon, authenticated
  using (
    not is_private
    or (select private.is_admin())
    or private.sees_event(id, host_id, (select auth.uid())) is not null
  );
create policy "An invite is only for its guest, the event's admins and Carza" on public.event_invites
  as restrictive to authenticated
  using (
    (select private.is_admin())
    or private.is_me(user_id)
    or private.can_manage_guests(event_id)
  );

create policy "An application is only for the business's owner and Carza" on public.dealer_applications
  as restrictive to authenticated
  using (
    (select private.is_admin())
    or private.works_at(dealership_id, 'owner', (select auth.uid())) is not null
  );
create policy "An application is only for the business's owner and Carza" on public.shop_applications
  as restrictive to authenticated
  using (
    (select private.is_admin())
    or private.works_at(dealership_id, 'owner', (select auth.uid())) is not null
  );
create policy "Documents are only for the business's owner and Carza" on public.dealer_documents
  as restrictive to authenticated
  using (
    (select private.is_admin())
    or private.works_at(dealership_id, 'owner', (select auth.uid())) is not null
  );
create policy "Activity is only for the business's team and Carza" on public.dealership_audit_log
  as restrictive to authenticated
  using (
    (select private.is_admin())
    or (
      not internal
      and private.sees_activity(dealership_id, entity_type, (select auth.uid())) is not null
    )
  );
create policy "Invitations are only for the business's owner and admins" on public.dealership_invitations
  as restrictive to authenticated
  using (private.works_at(dealership_id, 'admin', (select auth.uid())) is not null);

-- Nobody finds a business by its license, so it needs no index. An open invitation is found by its business,
-- so its index can hold the address through lower(), which a read of `email` doesn't use. Addresses are
-- lower case already: there is still one open invitation for each.
drop index public.dealer_applications_license_idx;
drop index public.dealership_invitations_open_uniq;
create unique index dealership_invitations_open_uniq
  on public.dealership_invitations (dealership_id, lower(email))
  where accepted_at is null;

-- No statistics are kept on these columns. Setting a column to the type it already has drops the ones there
-- are, without rewriting the table.
alter table public.posts
  alter column body type text,
  alter column body set statistics 0,
  alter column photos type jsonb,
  alter column photos set statistics 0,
  alter column tags type text[],
  alter column tags set statistics 0;
alter table public.dealership_audit_log
  alter column summary type text,
  alter column summary set statistics 0,
  alter column detail type text,
  alter column detail set statistics 0,
  alter column data type jsonb,
  alter column data set statistics 0;
alter table public.events
  alter column title set statistics 0,
  alter column description set statistics 0,
  alter column cover_path set statistics 0,
  alter column timezone set statistics 0,
  alter column venue_name set statistics 0,
  alter column address set statistics 0,
  alter column postal_code set statistics 0,
  alter column city set statistics 0,
  alter column region set statistics 0,
  alter column location set statistics 0;
alter table public.dealer_applications
  alter column legal_name set statistics 0,
  alter column license_state set statistics 0,
  alter column license_number set statistics 0,
  alter column lot_size set statistics 0,
  alter column representative_name set statistics 0,
  alter column representative_title set statistics 0,
  alter column review_message set statistics 0,
  alter column applicant_note set statistics 0;
alter table public.shop_applications
  alter column legal_name set statistics 0,
  alter column registration_state set statistics 0,
  alter column registration_number set statistics 0,
  alter column representative_name set statistics 0,
  alter column representative_title set statistics 0,
  alter column review_message set statistics 0,
  alter column applicant_note set statistics 0;
alter table public.dealer_documents
  alter column storage_path set statistics 0,
  alter column file_name set statistics 0;
alter table public.dealership_invitations
  alter column email set statistics 0;
alter index public.dealership_invitations_open_uniq alter column 2 set statistics 0;

-- `set statistics 0` alone keeps the ones there are: stop, with nothing changed, if any are left.
do $$
begin
  if exists (
    select 1
    from pg_statistic
    join pg_attribute on attrelid = starelid and attnum = staattnum
    where attstattarget = 0
  ) then
    raise exception 'Statistics are still kept on a private column.';
  end if;
end $$;

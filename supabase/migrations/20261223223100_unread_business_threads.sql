-- The number on the message icon also counts a member's conversations with dealers and service shops.
-- The Messages page lists those and marks them unread; the icon only counted the ones between members,
-- so a dealer's reply showed nothing on it. Only the member's own side counts: a business's team has an
-- inbox of its own. As it was (20261103010000_direct_messages.sql), with those conversations added.
create or replace function public.unread_direct_count()
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
  from public.conversation_participants me
  join public.conversations c on c.id = me.conversation_id
  where me.user_id = (select auth.uid())
    and c.last_message_at > coalesce(me.last_read_at, '-infinity'::timestamptz)
    and case
      when c.dm_low is not null then
        (case when c.dm_low = me.user_id then c.dm_high else c.dm_low end)
          <> all (coalesce((select private.blocked_ids()), '{}'))
      else
        c.created_by = me.user_id
        and (
          c.service_shop_id is not null
          -- The Messages page leaves out a dealership that is no longer on Carza.
          or exists (select 1 from public.dealerships d where d.id = c.dealership_id)
        )
    end;
$$;

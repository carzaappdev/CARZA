-- A read of a private row checks the access rule before the contents of its private columns: a message's
-- text, a private event's link, a seller's private details. Who may read what stays the same.

-- Don't queue messages behind this if something else holds them: give up after five seconds with nothing
-- changed, and run it again.
set local lock_timeout = '5s';

-- The three access rules count as the cheapest condition there is. `create or replace function` puts the
-- cost back to the default: give it again there.
alter function private.is_conversation_member(uuid) cost 0.0001;
alter function private.can_manage_guests(uuid) cost 0.0001;
alter function private.can_manage_listing(uuid) cost 0.0001;

-- A link is read by its event, so its token needs no index. No two tokens are the same: each is 18
-- random bytes.
alter table public.event_invite_links drop constraint event_invite_links_token_key;

-- No statistics are kept on these columns. Setting a column to the type it already has drops the ones
-- there are, and rewrites nothing.
alter table public.messages
  alter column body type text,
  alter column body set statistics 0;
alter table public.event_invite_links
  alter column token type text,
  alter column token set statistics 0;
alter table public.listing_private_locations
  alter column location type extensions.geography(point, 4326),
  alter column location set statistics 0,
  alter column postal_code type text,
  alter column postal_code set statistics 0,
  alter column phone type text,
  alter column phone set statistics 0;

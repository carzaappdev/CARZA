-- Creators and Collections. Carza approves some members as Creators; their public profile shows
-- Collections (named, curated sets of showcase vehicles) where everyone else has My Garage. Regular
-- members and garage_cars are untouched.
--
-- Collection vehicles are not garage cars: the vehicle catalog has no hypercar makes, so a vehicle
-- here is a free-text name, a year and reference photos from four angles.
--
-- Values. Owners can note what a collection or a vehicle is worth (whole US dollars) and choose
-- whether to show it. value_usd is what they entered. public_value_usd is a generated column that
-- equals it only while show_value is on, so what the public sees can never drift from the toggle.
-- anon and authenticated can select every column EXCEPT value_usd, so a hidden value can't be read
-- through the API by anyone: not in a select, a filter, a sort or a `returning`. Owners read their
-- own entries back with my_collection_values().
-- The price of that: these two tables can't be read with `select *` (or anything else that needs the
-- whole row, like an embedded `(count)`). List the columns. And never grant select on the whole
-- table: that would publish every hidden value.

-- ---------------------------------------------------------------------------
-- Creator status. No grant: users can't set it; only admins can, through set_creator().
-- ---------------------------------------------------------------------------
alter table public.profiles add column creator_at timestamptz;

-- Is this person an approved Creator right now? Used by the policies below.
create function private.is_creator(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = p_user_id and p.creator_at is not null
  );
$$;

revoke all on function private.is_creator(uuid) from public;
grant execute on function private.is_creator(uuid) to anon, authenticated;

-- Approve someone as a Creator, or take that back (admins only). Approving again keeps the first date.
create function public.set_creator(p_user_id uuid, p_creator boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can approve Creators' using errcode = '42501';
  end if;
  update public.profiles
  set creator_at = case when p_creator then coalesce(creator_at, now()) end
  where id = p_user_id;
end;
$$;

revoke all on function public.set_creator(uuid, boolean) from public, anon;
grant execute on function public.set_creator(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- collections: a Creator's named sets of showcase vehicles, shown in the order they were made.
-- Up to 20 per person.
-- ---------------------------------------------------------------------------
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Text limits count every character (not only the trimmed ones), so padding with spaces can't
  -- store more than the limit.
  name text not null check (char_length(name) <= 65 and char_length(btrim(name)) >= 1),
  description text check (char_length(description) <= 250 and char_length(btrim(description)) >= 1),
  -- What the owner says it is worth, in whole US dollars. Not selectable through the API (see grants).
  value_usd bigint check (value_usd between 1 and 999999999999),
  show_value boolean not null default false,
  -- What the public sees: the owner's entry while show_value is on, otherwise nothing.
  public_value_usd bigint generated always as (case when show_value then value_usd end) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Target for collection_vehicles' composite key, so a vehicle's owner is always its collection's owner.
  constraint collections_id_owner_key unique (id, owner_id)
);

-- A person's collections in display order. Also covers the owner foreign key.
create index collections_owner_idx on public.collections (owner_id, created_at);

create trigger collections_set_updated_at before update on public.collections
  for each row execute function private.set_updated_at();

alter table public.collections enable row level security;

revoke all on public.collections from anon, authenticated;
-- Column by column: everything except value_usd.
grant select (id, owner_id, name, description, show_value, public_value_usd, created_at, updated_at)
  on public.collections to anon, authenticated;
grant insert (name, description, value_usd, show_value) on public.collections to authenticated;
grant update (name, description, value_usd, show_value) on public.collections to authenticated;
grant delete on public.collections to authenticated;

-- Public only while the owner is an approved Creator. Owners always see their own.
create policy "Creator collections are public, minus blocked people" on public.collections
  for select to anon, authenticated
  using (
    owner_id = (select auth.uid())
    or (
      owner_id <> all (coalesce((select private.blocked_ids()), '{}'))
      and private.is_creator(owner_id)
    )
  );
create policy "Creators add their own collections" on public.collections
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_creator((select auth.uid()))));
-- The Creator check sits in `with check` only, so an edit after approval is taken back fails loudly
-- instead of quietly changing nothing.
create policy "Creators edit their own collections" on public.collections
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and (select private.is_creator((select auth.uid()))));
-- No Creator check: people can still clean up after approval is taken back.
create policy "Users remove their own collections" on public.collections
  for delete to authenticated using (owner_id = (select auth.uid()));

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('collection_add', 40, 86400);

create function private.collections_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.enforce_rate_limit('collection_add');
  -- Serialize per owner so two parallel inserts can't both squeeze past the cap.
  perform 1 from public.profiles where id = new.owner_id for update;
  if (select count(*) from public.collections c where c.owner_id = new.owner_id) >= 20 then
    raise exception 'Creators can have up to 20 collections' using errcode = 'CZ409';
  end if;
  return new;
end;
$$;

revoke all on function private.collections_before_insert() from public, anon, authenticated;

create trigger collections_before_insert before insert on public.collections
  for each row execute function private.collections_before_insert();

-- ---------------------------------------------------------------------------
-- collection_vehicles: the vehicles inside a collection, shown in the order they were added.
-- Up to 30 per collection.
-- ---------------------------------------------------------------------------
create table public.collection_vehicles (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null,
  owner_id uuid not null default auth.uid(),
  -- Free text, e.g. "Lamborghini Veneno".
  name text not null check (char_length(name) <= 80 and char_length(btrim(name)) >= 1),
  year smallint not null check (year between 1886 and 2100),
  -- Same rules as collections: the owner's entry, and the public copy that follows show_value.
  value_usd bigint check (value_usd between 1 and 999999999999),
  show_value boolean not null default false,
  public_value_usd bigint generated always as (case when show_value then value_usd end) stored,
  -- Reference photos in the owner's folder of the post-photos bucket (uploaded through reserve_upload),
  -- like garage photos. The front one is required.
  photo_front text not null
    constraint collection_vehicles_photo_front_check
    check (photo_front ~ ('^' || owner_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  photo_side text
    constraint collection_vehicles_photo_side_check
    check (photo_side ~ ('^' || owner_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  photo_rear text
    constraint collection_vehicles_photo_rear_check
    check (photo_rear ~ ('^' || owner_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  photo_top text
    constraint collection_vehicles_photo_top_check
    check (photo_top ~ ('^' || owner_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The collection must be the owner's own. Deleting it (or the owner's account) removes its vehicles.
  foreign key (collection_id, owner_id) references public.collections (id, owner_id) on delete cascade
);

-- A collection's vehicles in display order. Its first two columns cover the foreign key.
create index collection_vehicles_collection_idx
  on public.collection_vehicles (collection_id, owner_id, created_at);

create trigger collection_vehicles_set_updated_at before update on public.collection_vehicles
  for each row execute function private.set_updated_at();

alter table public.collection_vehicles enable row level security;

revoke all on public.collection_vehicles from anon, authenticated;
-- Column by column: everything except value_usd.
grant select (
  id, collection_id, owner_id, name, year, show_value, public_value_usd, photo_front, photo_side,
  photo_rear, photo_top, created_at, updated_at
) on public.collection_vehicles to anon, authenticated;
grant insert (
  collection_id, name, year, value_usd, show_value, photo_front, photo_side, photo_rear, photo_top
) on public.collection_vehicles to authenticated;
-- No collection_id: a vehicle stays in the collection it was added to.
grant update (name, year, value_usd, show_value, photo_front, photo_side, photo_rear, photo_top)
  on public.collection_vehicles to authenticated;
grant delete on public.collection_vehicles to authenticated;

create policy "Creator collection vehicles are public, minus blocked people"
  on public.collection_vehicles
  for select to anon, authenticated
  using (
    owner_id = (select auth.uid())
    or (
      owner_id <> all (coalesce((select private.blocked_ids()), '{}'))
      and private.is_creator(owner_id)
    )
  );
-- The composite foreign key makes sure the collection is theirs too.
create policy "Creators add vehicles to their own collections" on public.collection_vehicles
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_creator((select auth.uid()))));
create policy "Creators edit their own collection vehicles" on public.collection_vehicles
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and (select private.is_creator((select auth.uid()))));
create policy "Users remove their own collection vehicles" on public.collection_vehicles
  for delete to authenticated using (owner_id = (select auth.uid()));

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('collection_vehicle_add', 300, 86400);

create function private.collection_vehicles_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.enforce_rate_limit('collection_vehicle_add');
  -- Serialize per collection so parallel inserts can't both squeeze past the cap. Only ever the
  -- owner's own collection: this runs before row level security and the foreign key, and those are
  -- what turn away a vehicle aimed at someone else's collection. Locking or counting that one here
  -- would tell a stranger it exists and is full.
  perform 1 from public.collections
    where id = new.collection_id and owner_id = new.owner_id for update;
  if not found then
    return new;
  end if;
  if (select count(*) from public.collection_vehicles v where v.collection_id = new.collection_id) >= 30 then
    raise exception 'A collection holds up to 30 vehicles' using errcode = 'CZ409';
  end if;
  return new;
end;
$$;

revoke all on function private.collection_vehicles_before_insert() from public, anon, authenticated;

create trigger collection_vehicles_before_insert before insert on public.collection_vehicles
  for each row execute function private.collection_vehicles_before_insert();

-- ---------------------------------------------------------------------------
-- The owner's own entries, shared or not, for their edit forms: one row for the collection itself
-- (vehicle_id is null) and one per vehicle. Security definer because nobody can select value_usd;
-- it only ever returns the caller's own rows, and nothing for a collection that isn't theirs.
-- ---------------------------------------------------------------------------
create function public.my_collection_values(p_collection_id uuid)
returns table (vehicle_id uuid, value_usd bigint, show_value boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select null::uuid, c.value_usd, c.show_value
  from public.collections c
  where c.id = p_collection_id and c.owner_id = (select auth.uid())
  union all
  select v.id, v.value_usd, v.show_value
  from public.collection_vehicles v
  where v.collection_id = p_collection_id and v.owner_id = (select auth.uid());
$$;

revoke all on function public.my_collection_values(uuid) from public, anon;
grant execute on function public.my_collection_values(uuid) to authenticated;

-- Fail loudly if a hidden value turned out readable after all (say, a grant this migration didn't
-- expect), instead of quietly publishing what owners chose to hide.
do $$
begin
  if has_column_privilege('anon', 'public.collections', 'value_usd', 'select')
    or has_column_privilege('authenticated', 'public.collections', 'value_usd', 'select')
    or has_column_privilege('anon', 'public.collection_vehicles', 'value_usd', 'select')
    or has_column_privilege('authenticated', 'public.collection_vehicles', 'value_usd', 'select')
  then
    raise exception 'value_usd must not be selectable by anon or authenticated';
  end if;
end;
$$;

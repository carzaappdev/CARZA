-- 3D models for the vehicles in Creators' collections (the owner, 2026-12-15: "Integrate the attached
-- Huracán V5 model into Carza's existing Creator Collections … Make this reusable for future
-- vehicles", with the kit's notes: only an approved model, only to someone who can see the vehicle,
-- and the same rule on the file itself).
--
-- Carza supplies a model; a Creator does not upload one. A Carza admin attaches the file to one
-- vehicle, where it waits as "pending"; publishes it ("approved"); and can take it back
-- ("withdrawn") or remove it. Members and visitors only ever learn of an approved model, and only for
-- a vehicle they can see. The vehicle's photos are untouched: a model is a separate record.
--
-- Purely additive: one table, one private bucket with its policies, three functions for Carza's
-- admins. Nothing the live app calls changes what it does.

-- ---------------------------------------------------------------------------
-- Storage: {owner_id}/{model id}.glb, private
-- ---------------------------------------------------------------------------
-- The owner's folder, so the files of an account that is deleted are found with the rest of its
-- files. Private: nothing is read without the policy below saying so, and the app hands out a link
-- that lasts minutes.
--
-- Unlike every other bucket, the file is uploaded directly, by a Carza admin's own session (the
-- insert policy below). Other buckets take files from any member, so they go through
-- public.reserve_upload() and a link the server signs; here the rule is "Carza's admins", which a
-- policy says in full, so no server key is needed for it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('vehicle-models', 'vehicle-models', false, 52428800, array['model/gltf-binary'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- collection_vehicle_models: one model a vehicle
-- ---------------------------------------------------------------------------
create table public.collection_vehicle_models (
  -- The model's own id: what the app asks for the file by.
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null unique references public.collection_vehicles (id) on delete cascade,
  -- The vehicle's owner, whose folder the file is in. Set from the vehicle when a model is attached.
  owner_id uuid not null references public.profiles (id) on delete cascade,
  storage_path text not null unique,
  bytes bigint not null check (bytes between 1 and 52428800),
  status text not null default 'pending' check (status in ('pending', 'approved', 'withdrawn')),
  -- Which of Carza's admins attached it and published it. Never shown outside Carza.
  added_by uuid references public.profiles (id) on delete set null,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint collection_vehicle_models_path_check
    check (storage_path = owner_id::text || '/' || id::text || '.glb')
);

create index collection_vehicle_models_owner_idx on public.collection_vehicle_models (owner_id);
create index collection_vehicle_models_added_by_idx on public.collection_vehicle_models (added_by);
create index collection_vehicle_models_approved_by_idx
  on public.collection_vehicle_models (approved_by);

create trigger collection_vehicle_models_set_updated_at
  before update on public.collection_vehicle_models
  for each row execute function private.set_updated_at();

alter table public.collection_vehicle_models enable row level security;

revoke all on public.collection_vehicle_models from anon, authenticated;
-- Column by column: not who attached or published it.
grant select (id, vehicle_id, owner_id, storage_path, bytes, status, created_at, updated_at)
  on public.collection_vehicle_models to anon, authenticated;

-- A pending or withdrawn model is Carza's alone. An approved one is seen by whoever can see its
-- vehicle: the subquery runs as the person asking, so the vehicle's own rules decide (its owner is
-- still a Creator, and neither has blocked the other). No write policies: the functions below are the
-- only way in.
create policy "An approved model shows with its vehicle; Carza sees them all"
  on public.collection_vehicle_models
  for select to anon, authenticated
  using (
    (select private.is_admin())
    or (
      status = 'approved'
      and exists (
        select 1 from public.collection_vehicles v
        where v.id = collection_vehicle_models.vehicle_id
      )
    )
  );

-- The file follows its record: whoever may read the model's row may read its file. (The subquery
-- runs as the person asking, so the policy above decides.) Apart from that, only Carza's admins do.
create policy "A model file is read with its model" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'vehicle-models'
    and exists (
      select 1 from public.collection_vehicle_models m where m.storage_path = objects.name
    )
  );
-- Carza's admins put a file in a Creator's folder, under a new id, and can take it out again. Admins
-- also need to see a file that has no record yet (between the upload and attaching it).
create policy "Carza admins see model files" on storage.objects
  for select to authenticated
  using (bucket_id = 'vehicle-models' and (select private.is_admin()));
create policy "Carza admins add model files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'vehicle-models'
    and (select private.is_admin())
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.glb$'
    and private.is_creator(private.try_uuid((storage.foldername(name))[1]))
  );
create policy "Carza admins remove model files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'vehicle-models' and (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Carza's admins: attach, publish or take back, remove
-- ---------------------------------------------------------------------------

-- Attaches an uploaded file to a vehicle as its model, pending. `p_model_id` is the id the file was
-- uploaded under ({owner_id}/{p_model_id}.glb): the file has to be there. A vehicle has one model:
-- attaching another replaces it, and answers with the old file's path so the caller can remove it.
create function public.admin_attach_vehicle_model(p_vehicle_id uuid, p_model_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_path text;
  v_bytes bigint;
  v_old text;
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins attach models' using errcode = '42501';
  end if;
  select v.owner_id into v_owner from public.collection_vehicles v where v.id = p_vehicle_id for update;
  if v_owner is null then
    raise exception 'Vehicle not found' using errcode = 'P0002';
  end if;
  v_path := v_owner::text || '/' || p_model_id::text || '.glb';
  select (o.metadata ->> 'size')::bigint into v_bytes
  from storage.objects o where o.bucket_id = 'vehicle-models' and o.name = v_path;
  if v_bytes is null then
    raise exception 'The model file is not there' using errcode = 'P0002';
  end if;

  delete from public.collection_vehicle_models m where m.vehicle_id = p_vehicle_id
  returning m.storage_path into v_old;
  insert into public.collection_vehicle_models (id, vehicle_id, owner_id, storage_path, bytes, added_by)
  values (p_model_id, p_vehicle_id, v_owner, v_path, v_bytes, auth.uid());
  return v_old;
end;
$$;

-- Publishes a model ('approved') or takes it back ('withdrawn'). By the model's own id, not its
-- vehicle's: if another admin has replaced the file since this one looked at it, the model that was
-- looked at is gone, and this says so instead of publishing one nobody has seen.
create function public.admin_set_vehicle_model_status(p_model_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins publish models' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('approved', 'withdrawn') then
    raise exception 'A model is approved or withdrawn' using errcode = '22023';
  end if;
  update public.collection_vehicle_models m
  set status = p_status,
      approved_by = case when p_status = 'approved' then auth.uid() else m.approved_by end,
      approved_at = case when p_status = 'approved' then now() else m.approved_at end
  where m.id = p_model_id;
  if not found then
    raise exception 'That model is not there any more' using errcode = 'P0002';
  end if;
end;
$$;

-- Detaches a model from its vehicle (by the model's own id, for the same reason). Answers with the
-- file's path, for the caller to remove the file.
create function public.admin_remove_vehicle_model(p_model_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins remove models' using errcode = '42501';
  end if;
  delete from public.collection_vehicle_models m where m.id = p_model_id
  returning m.storage_path into v_path;
  if v_path is null then
    raise exception 'That model is not there any more' using errcode = 'P0002';
  end if;
  return v_path;
end;
$$;

revoke all on function public.admin_attach_vehicle_model(uuid, uuid) from public, anon;
revoke all on function public.admin_set_vehicle_model_status(uuid, text) from public, anon;
revoke all on function public.admin_remove_vehicle_model(uuid) from public, anon;
grant execute on function public.admin_attach_vehicle_model(uuid, uuid) to authenticated;
grant execute on function public.admin_set_vehicle_model_status(uuid, text) to authenticated;
grant execute on function public.admin_remove_vehicle_model(uuid) to authenticated;

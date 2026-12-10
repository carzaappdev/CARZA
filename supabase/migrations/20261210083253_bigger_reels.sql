-- Bigger reels (the owner, 2026-12-10): up to 3 minutes and 1 GB. They were held to 60 seconds and 50 MB,
-- the file cap of Supabase's free plan, which the project is no longer on.
--
-- Reels are still stored and played as uploaded: there is no transcoding, so a big file is a big
-- download for whoever watches it. Supabase's own global file size limit (Storage settings, per
-- project) has to be raised to 1 GB by hand as well: a bucket's limit cannot lift it.
--
-- Nothing changes for the code that is live now: every reel that fits today still fits. The upload
-- limits stay as they are (10 videos an hour and 30 a day for each member).

-- Three minutes, with the same second of slack the app's own check allows.
alter table public.reels
  drop constraint reels_duration_seconds_check,
  add constraint reels_duration_seconds_check check (duration_seconds > 0 and duration_seconds <= 181);

-- A reel's cover image stays small. It shares the bucket with its video, and a bucket has one size limit:
-- at 1 GB that limit would cover the image's slot too, and an image's slot is counted as a photo (200
-- an hour for each member), not as a video (10). So a cover is held to 2 MB here, on the stored file's
-- own record, whichever request put it there (the app makes covers from one frame, 1080 pixels at
-- most: a few hundred KB). Everything in the bucket that is not a video counts as a cover.
--
-- Storage records a file, with its size, once the bytes have arrived. A refusal here fails the upload
-- and Storage removes what it had stored. 42501 is the code it answers with "not allowed" rather than
-- a server error. This goes in before the limit is raised, below: there is never a moment with only
-- the 1 GB.
create function private.reel_covers_stay_small()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- An update that leaves the file as it was is not a new file: Storage touching the row, or one of
  -- its own upgrades rewriting every row, must never fail on something stored before this rule.
  if tg_op = 'UPDATE'
     and (new.bucket_id, new.name, new.version, new.metadata->'size')
       is not distinct from (old.bucket_id, old.name, old.version, old.metadata->'size') then
    return new;
  end if;
  -- CASE, so the number is only read once it is known to be one.
  if new.name !~ '\.(mp4|mov|webm)$'
     and (case when new.metadata->>'size' ~ '^[0-9]{1,18}$'
            then (new.metadata->>'size')::bigint > 2097152 else false end) then
    raise exception 'A reel''s cover image can be up to 2 MB' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reel_covers_stay_small() from public, anon, authenticated;

create trigger reel_covers_stay_small
  before insert or update on storage.objects
  for each row
  when (new.bucket_id = 'reels')
  execute function private.reel_covers_stay_small();

-- 1 GB for the video.
update storage.buckets set file_size_limit = 1073741824 where id = 'reels';

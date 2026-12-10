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

-- 1 GB for the video. Posters share the bucket and stay small: the app makes them.
update storage.buckets set file_size_limit = 1073741824 where id = 'reels';

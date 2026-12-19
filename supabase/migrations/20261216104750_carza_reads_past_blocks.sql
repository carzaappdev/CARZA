-- Carza's admins read every post, reel and event, whoever has blocked whom.
--
-- The gap this closes: Carza takes a reported post, reel or event down by deleting it as an admin
-- (the report queue, lib/actions/moderation.ts). A delete only reaches rows its caller can read, and
-- the three "public, minus blocked people" policies apply to admins like anyone else. So when a
-- member had blocked a Carza admin, or an admin had blocked them, the admin's delete found nothing
-- and raised nothing, and the report was closed as "removed" with the thing still up. Blocking
-- Carza's admins was a way to stay out of their reach.
--
-- Part reviews got the same policy from the start (20261216081250_part_reviews.sql). Purely
-- additive: three more permissive select policies, for admins only. Nobody else reads anything they
-- couldn't before, and the delete policies ("Authors and admins delete ...") are as they were.
-- An admin now also sees, on the screens that read these tables directly, what a blocked pair would
-- otherwise hide from them: that is the point for someone who moderates, and it means an admin
-- account's own blocks no longer hide posts, reels or events from that account. A block still stops
-- every interaction across it (likes, replies, follows, RSVPs, messages), for admins as for anyone.

create policy "Carza reads every post" on public.posts
  for select to authenticated using ((select private.is_admin()));
create policy "Carza reads every reel" on public.reels
  for select to authenticated using ((select private.is_admin()));
create policy "Carza reads every event" on public.events
  for select to authenticated using ((select private.is_admin()));

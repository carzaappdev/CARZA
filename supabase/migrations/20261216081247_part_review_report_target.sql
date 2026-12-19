-- New enum value for part reviews (the owner, 2026-12-16). It gets a migration of its own because
-- Postgres refuses to use an enum value in the transaction that adds it; the reviews migration that
-- follows uses it.
-- Purely additive: no existing row or deployed code refers to this value.

-- A review of a part can be reported, like a post. target_id is the review's id.
alter type public.report_target add value if not exists 'part_review';

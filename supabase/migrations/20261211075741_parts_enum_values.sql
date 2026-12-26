-- New enum value for the Parts login (the owner, 2026-12-10). It gets a migration of its own because
-- Postgres refuses to use an enum value in the transaction that adds it; the parts migration that
-- follows uses it.
-- Purely additive: no existing row or deployed code refers to this value.

-- A parts shop's page can be reported, like a service shop's. target_id is the business's id.
-- (Carza's decisions on a parts shop reuse the shop_* notification types, with data.kind = 'parts'.)
alter type public.report_target add value if not exists 'parts_shop';

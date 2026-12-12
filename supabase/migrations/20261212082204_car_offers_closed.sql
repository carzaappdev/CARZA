-- Nobody can make or answer an offer on a car any more.
--
-- Offers on cars are out of the app (Mahdy, 2026-12-12: dealers would face too many spam offers), and
-- no screen makes or answers one. These three functions were the only way in (the offers tables have
-- no write policies), so closing them to every caller closes offers through the API as well: a member
-- calling one directly is refused, as is the server.
--
-- Nothing is dropped. The tables, their history and the functions themselves stay until Mahdy says to
-- remove them. Reading is unchanged (a buyer their own offers, a dealership those on its cars), and
-- the triggers that close a car's offers when it is sold or removed still run for any that exist.

revoke execute on function public.make_offer(uuid, bigint, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.respond_to_offer(uuid, text, bigint, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.answer_offer(uuid, text, bigint, text)
  from public, anon, authenticated, service_role;

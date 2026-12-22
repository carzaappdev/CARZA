-- Offers on cars are closed in the database too.
--
-- Offers on cars are out of the app (Mahdy, 2026-12-12: dealers would face too many spam offers), and
-- no screen makes, answers or shows one. This closes what was left behind the screens:
--
--   * The three functions that make or answer an offer can be run by nobody through the API: not a
--     member, not a visitor, not the server's own key. Until now a member calling one directly got in.
--   * The two tables can no longer be read by members (a buyer could read their own offers, a
--     dealership those on its cars, Carza all of them). Members never could write them. The server's
--     key can read them and nothing more; it could write them.
--
-- Nothing is dropped. The tables, any history in them and the functions themselves stay until Mahdy
-- says to remove them. The triggers that close a car's offers when it is sold or removed, and when a
-- buyer's account goes, run as the database owner and still work for any offer that exists.
--
-- If one of these functions is ever dropped and created again it comes back open to everyone (the
-- default for a new function in public): repeat the revoke. `create or replace` keeps it.

revoke execute on function public.make_offer(uuid, bigint, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.respond_to_offer(uuid, text, bigint, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.answer_offer(uuid, text, bigint, text)
  from public, anon, authenticated, service_role;

revoke all on public.offers, public.offer_events from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.offers, public.offer_events from service_role;

-- A business's row is public once Carza has approved it as a dealership, and its own team and Carza
-- always see it. Until now the whole row could be read through the API, because the table was
-- granted whole (20261024223806_dealerships.sql). Three of its columns are not the public's
-- business: the email address Carza reaches the business at, who created it, and when Carza
-- approved it. No page shows them to anyone but the team and Carza.
--
-- From here on the API reads the columns named below and no others. The email is read through
-- dealership_email() (20261214113311), which answers the team and Carza; the other two are read
-- only by functions that run with their own rights (the review screens).
--
-- (The day Carza approved a business can still be told, near enough, from website_reviewed_at where
-- the business had a website then, and from updated_at. Those stay readable: the pages need the
-- first to decide whether to show the website. What this closes is the email and the creator.)
--
-- Safe for the code that is live: it stopped reading the email column in the release before this
-- one, and never read the other two through the API.
--
-- A column added to this table later is readable through the API by nobody until it is added to
-- this grant. That is the safe way round: add it here if the public, or the team, should read it.
revoke select on public.dealerships from anon, authenticated;

grant select (
  id, slug, name, description, phone, website, website_reviewed_at, address_line1, address_line2,
  city, region, postal_code, location, timezone, logo_path, cover_path, opening_hours,
  verification_status, created_at, updated_at
) on public.dealerships to anon, authenticated;

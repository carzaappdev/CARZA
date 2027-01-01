# Carza — Project Rules for Claude Code

You are working on **Carza**, a local-first car community app (social feed, reels, events).
Mahdy is the lead developer. Treat this file as law. If a request conflicts with it, say so before acting.

## Product (what we're building)
**What production serves today (decided 2026-10-27; Garage added 2026-11-04): the launch app, exactly four tabs.**
- **Feed** — Threads-style social feed: text + photo posts, likes, replies, follows, profiles.
- **Reels** — short vertical car videos you swipe through.
- **Events** — anyone can host a car event (meet, cruise, show); others RSVP.
- **Garage** — My Garage: your cars, their builds, and parts matched to each one (`/account/garage`).
- Auth (email/password, Apple, Google) and profiles carry over.
- **Joining** (Mahdy, 2026-12-12) — Join Carza asks for a display name and an @username. Each account
  has one of each, and no two accounts share a username. Someone who joins with Google or Apple
  chooses their username as the first step of setup. Open, asked the same day: whether display
  names must be unique too. Today they are not.
- **Agreeing to the Terms** (Mahdy, 2026-12-25: "Yes", to a record of who agreed and when) — joining
  records which version of Carza's Terms, Privacy Policy and Community Guidelines the member agreed to,
  and when. Claude's reading, waiting for Mahdy's word: with Google or Apple it is recorded as they come
  back to a new account; a business that joins with its application is recorded the same way; only the
  member can read their record, it is in "Download your data", nobody can change it, and it goes with the
  account; members who joined before have none, and are asked with the next version of the texts. The
  database keeps it (`supabase/migrations/20261225010500_legal_agreements.sql`).
- **Keep me signed in** (Mahdy, 2026-12-21: "Add 'Keep me signed in' button to the sign in page") — a
  box on every sign-in page (the members' page and the Dealer, Service and Parts logins), ticked to
  start with. Ticked, a member stays signed in as everyone did before; unticked, they are signed out
  once the browser, or the Carza app on the home screen, has been closed, or 24 hours after signing in,
  whichever comes first (Mahdy's answers the same day; the 24 hours because phones often never really
  close the browser). Claude's reading, waiting for Mahdy's word: the box counts for Google and Apple on
  the same page; alerts stay off in a session signed in with it unticked, since they would go on
  reaching the device after the session ends; the choice belongs to the session it was made for and
  counts for no other; signing out, or being signed out this way, forgets it and the ZIP code picked on
  the device; joining, and the links in Carza's emails, keep a member signed in (they have no box).
- **Bot check** (Mahdy, 2026-12-25: "Yes, build both", to a bot check for sign-up and a backup of photos
  and videos) — signing in, joining, asking for a new password and having a confirmation email sent again
  go with a check by Cloudflare (Turnstile) that a person is doing it. Claude's reading, waiting for
  Mahdy's word: it is on the business logins and applications too, since Supabase asks for it everywhere
  or nowhere; most people see nothing, and someone Cloudflare isn't sure about ticks a box that comes up
  above the button once they have pressed it, never before, so that it can't come up under their finger;
  nothing is loaded from Cloudflare before someone uses the form, or comes to a business login
  with the email they typed on the welcome screen; when the check can't load, the form goes on without
  it, and once Supabase's own protection is on it says so in plain words; Google, Apple, the links in
  Carza's emails and staying signed in go without it; it runs only where the site key is set
  (production), so previews and local builds have none; and the Privacy Policy says what Cloudflare sees.
- **Signing out and alerts** (Mahdy, 2026-12-24: "Yes", to both sign-in follow-ups) — alerts belong to
  whoever is signed in: signing out stops them on that device, whichever button it is. Claude's reading,
  waiting for Mahdy's word: "Sign out of all devices", and a new password, which signs out the member's
  other devices, stop them on those devices too; signing in again doesn't turn them back on: Settings
  shows them off, and Notifications offers them.
- **Verified badges** (Mahdy, 2026-12-12) — a small badge on the bottom right of a profile picture,
  wherever the picture is shown (posts, DMs, profiles, lists): white for the official Carza account,
  blue for a member Carza has verified. Only Carza gives one (an admin, on the member's profile);
  members cannot apply, so never build a way to ask for one. "All the current users" got the blue
  badge: everyone with an account when the change was applied to the database. Anyone who joins
  after that has none until Carza gives it (Mahdy: "Only when I give it", 2026-12-12). The
  official account's only mark is the white badge: the older check next to its name is gone
  (Mahdy: "Only white badge", the same day). Don't add a check or badge next to its name.
- **Suspending a member** (Mahdy, 2026-12-23: "Yes, build all three", to report alerts, suspending a
  member and the sign-in retry) — a Carza admin suspends a member from the member's profile and can lift
  it again. Claude's reading, waiting for Mahdy's word: the admin has to write down why, and only Carza's
  admins see it; the member is signed out everywhere, and at sign-in is told that the account is suspended
  and where to write; everyone but Carza's admins stops seeing their profile, posts, comments, reels,
  events, cars for sale and reviews, and nobody can message them; nothing they made is deleted, and
  lifting it brings it all back (they turn alerts on again themselves), and Carza keeps no record of it
  then; it lasts until an admin lifts it; Carza doesn't email the member; Carza's own accounts (the
  official account and admins) can't be suspended; it closes the reports on the account itself and on
  their messages, and the ones on what they posted stay open; a business they work for goes on without
  them (Carza suspends a business in its own review); a report says who the reported thing is by, with
  the way to their profile, and suspended members are listed at the bottom of Reports. The database
  enforces it (`supabase/migrations/20261223190722_suspend_members.sql`).

Production keeps serving exactly this until Mahdy explicitly approves switching it over. Never change what
production shows (`HIDDEN_FOR_LAUNCH` in `apps/web/src/lib/route-guard.ts`, the full-experience flag, a
production deploy, a migration on the production database) without that approval.

**What we're building for an all-at-once launch (decided 2026-12-08): the full app.** It runs only where
`NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1` is set (preview and local builds; see `apps/web/src/lib/stage.ts`).
- **Bottom navigation: five icon-only tabs, in this order: Community | Marketplace | Events | Profile |
  Coastal Drive.** No text labels on phones. Never add, remove, reorder or swap a tab unless Mahdy says
  so. (Five were decided on 2026-12-08; Mahdy added the sixth, the game, on 2026-12-09; on 2026-12-17
  moved News into Community: "remove the news tab. It should be incorporated into Community"; and on
  2026-12-20 put Events in My Garage's place: "replace the my garage tab with events tab. Remove events
  from community".) Claude's reading, waiting for Mahdy's word: My Garage is reached from Profile (the
  profile shows the garage, with Manage garage) and the account menu, as before, and a Creator's
  Collections the same way (the account menu lists Collections for a Creator); the Profile tab is the
  one lit on those pages.
- **Community** — one tab for the feed and News (Mahdy, 2026-12-18: "news and community need to be just
  one tab. here's the UI for the new communities tab"; before that, `Community | News | Events` ran
  across the top). Laid out from Mahdy's design: a **Trending** pill over a row of photo cards to
  swipe through (an **Events** pill beside it opened the events list until Events became a tab, on
  2026-12-20: "Remove events from community"), then `For You | Following`
  with a sliders button at its end that opens Builds and Clubs, then the posts: picture, name and
  time on one row with **Follow** and the menu at its end, the post at full width under it. Carza's
  news posts are part of For You. Mahdy's answers the same day: Events as a pill beside Trending;
  the verified badge stays on the profile picture (not beside the name, as the design drew it); no
  place on posts for now, only the time; and the design's mock photos are Mahdy's own, put on sample
  posts on the preview only, never on the live app and never in this repository. Trending (Mahdy,
  2026-12-21: "the 'trending' UI should be a caroseul of the top 20 trending posts/videos"; the same
  day Mahdy picked the most liked of the last 7 days, and "Big cards, video plays": the video in the
  middle plays by itself, muted) is a carousel of the top 20 posts with a photo and reels, ranked
  together, and never a post of words only (Mahdy, 2026-12-23: "The trending carousel should only be
  photo and video posts. No need for posts"; they were in it before). Each has been liked at least once,
  so a post nobody has liked can't land at the top of Community (Mahdy, 2026-12-21: "Keep one like",
  over filling the row with the newest posts). The last 7 days' most liked come first; where they can't
  fill the row, the most liked older ones follow them, and one person can have any number of cards
  (Mahdy, the same day, once the live row had shown a single card: "Add older liked posts" and "No
  limit per person", over Claude's earlier one per person). A member's like on their own post or reel
  isn't counted for Trending (Mahdy, the same day: "Don't count a member's own like"), so nobody fills
  the row by liking their own posts; the database keeps that count
  (`supabase/migrations/20261221221255_trending_others_likes.sql`).
  The "+" at the end of the Trending row asks a member which: Write a post, which goes to the post
  box, or Post a reel, which opens the reel uploader (Mahdy, 2026-12-22: "Need a way to upload
  reels", and "The + button" for where it goes).
  Reels are in the feed among the posts, in For You and in Following (Mahdy, the same day: "Reels
  posted on the app don't show on the community feed").
  The post box takes a video too, from a button of its own beside the photo one (Mahdy, 2026-12-23:
  "allow users to post videos direclty from feed").
  Claude's reading, waiting for Mahdy's word: the number of likes shown on a post or reel, and the
  order of For You, still take a member's own like;
  the video in the middle is the only one loaded, plays only while the row is on screen, never
  under reduced motion, Data Saver or a slow connection, and opens in the reel player; a play mark
  marks a video; a reel in the feed is laid out as a post is, with its caption for words, whole and at
  its own shape like a photo; For You ranks it as a post with a photo, its comments counting as replies;
  the reel at the middle of the screen plays by Trending's rules, muted, which doesn't count as a
  view; a tap opens it in the reel player, and its comments open in a sheet over the feed; the "+" sits on the Trending row and not in the top bar, which keeps Search,
  Notifications and the account menu; the post box stays at the top of the feed; a visitor who taps
  "+" is asked to join; "Post a reel" also stays on a member's own profile, beside the reels they
  have; Follow shows on posts by people the viewer doesn't follow; reels have no tab of their own,
  and open from the feed, from Trending, from profiles and from their own links;
  a video posted from the post box is a reel, so it is everywhere reels are, and its words are the
  reel's caption (300 characters at most, where a post has 500); one video, never beside photos; it
  goes to the top of the feed as a new post does; once Post is pressed, there or on the reel page, it
  goes on uploading while the member looks around Carza, with a notice that says when it's posted; only
  the feed's own box takes one, not a reply, a comment, an event's discussion or a tag's page; what is
  in the box stays when the feed is drawn again (the other feed, someone followed); "Post a reel" stays
  in "+".
- **Coastal Drive** — the driving game from the waitlist. Its tab (a controller icon, right of Profile)
  opens the game full-screen at `/play`, and the game's Exit comes back to the feed. Nothing for it goes
  on Community: Mahdy rejected the waitlist's artwork button and a tile there. Its menu has a **Top 10**
  (decided 2026-12-09): signed-in members by `@username` with their top speed in MPH (not points:
  Mahdy's change of 2026-12-10), the ten best only, one board for all routes. Carza's own accounts (the
  official `@carza` account and admins) are never ranked on it. The server refuses any speed a run was
  too short to reach, and Carza admins can take a member off the board. The app's game shows speed
  only: the kit's points are hidden in it (Mahdy, 2026-12-10). The waitlist's game (the launch build,
  while Coming Soon is on) is speed only too and has a Top 10 of its own, for people who joined the
  waitlist, each under a name they choose once (Mahdy, 2026-12-10; live that day). That board ends with
  the waitlist. The game itself is a vendored kit: never edit its files (`docs/COMING_SOON.md`).
- **Marketplace** — cars for sale from approved dealers and from verified members (Private
  listings, below), with `Cars | Parts | Services` across the top
  (decided 2026-12-09; one `Parts & Services` section with a switch inside before). Parts and Services
  are sections of Marketplace, NOT bottom tabs. Cars has a search box (Mahdy, 2026-12-12: "search
  'Range Rover' in the marketplace and immediately see listings for the specific vehicle"). Matching
  typed words against each car's year, make, model and trim is Claude's reading. The box opens the
  vehicle search screen (next entry). Parts is laid out like a store: what Carza sells itself featured
  first (Mahdy, 2026-12-16), then the Primary vehicle's parts (My Garage), then shelves by
  category. Carza has no checkout. An approved
  parts business can show its own price and a link to its own website on parts in the catalog, and
  has a shop page; members buy on the seller's site (Mahdy, 2026-12-10; before that the rule was no
  prices and no sellers at all). Carza sells products of its own too (Mahdy, 2026-12-16; the rule
  was "Carza doesn't sell parts" before), and a cart is decided and not built: see the next two
  entries.
- **The vehicle search screen** (Mahdy, 2026-12-16, with a design package for it: "Let's begin on
  the search function in marketplace. Reference the file attached") — tapping the search box on
  Marketplace → Cars opens the package's search screen, in its own look: its own top bar (the CARZA
  logo, the search area, saved cars, light/dark) in place of the app's header, the bottom tabs
  staying; the search box with Filters; recent searches; popular makes with View all; the eight body
  styles. Typing shows the matching cars from the real list; a make, a body style, a recent search
  or Search goes back to the Cars list with it applied and every other filter kept; leaving puts the
  list back as it was. A member's recent searches are kept with their account, five at most, and are
  in "Download your data". Mahdy's answers the same day: build it this way ("Yes, build it"), and
  "Not sure yet" whether the eight body-style car pictures are Carza's to use. Asked to confirm them
  and put the screen live, Mahdy answered "Publish." (2026-12-17), and the same day sent Carza's own
  pictures for the body styles (black cars on light, white cars on dark), which replace the package's. Claude's reading, waiting for Mahdy's word: a visitor's recent
  searches stay in that browser tab and are kept nowhere; the search area opens the filters (Location is
  first); typing shows the first six cars and "Show all"; the make badges are the car makers' own
  marks, used only to name the makes (the package's sources say where each comes from); a search
  already on the list fills the box when the screen opens; filters applied from the screen are not
  kept as a recent search; Back from a car opened from the screen comes back to the screen. The
  database enforces who reads and writes recent searches
  (`supabase/migrations/20261216211439_vehicle_search_recents.sql`).
- **A part's screen** (Mahdy, 2026-12-16, with a store app's product screen as the reference: "This
  is the UI for how parts will be displayed within the app") — a part is shown the way a store shows
  a product, in Carza's own colours, type and components, never the reference's: the picture's place
  at the top, the brand over the name, the price, a line about the member's vehicle, one main
  button, and tabs under it. The picture's place is the same size on every part, with a picture or
  without (Mahdy, the same day: "The photo container doesn't need to become smaller, keep the
  display for parts the same as the reference UI"). Mahdy's answers the same day: the main button is
  to add the part to **a cart in Carza**, and **photos come from the sellers** (each approved parts
  business adds photos to the parts it sells; where there are none, the picture's place shows the
  part's category: Sellers' photos, below). The cart is not built yet. It replaces "no checkout"
  above, so it is planned with Mahdy first (who takes the payment, shipping or pickup, returns,
  sales tax) and touches payments: ask before building any of it. Until it works end to end, Carza
  takes no orders and no payment, the main button opens the seller's own website, and nothing on a
  screen looks like a cart.
  Claude's reading, waiting for Mahdy's word: the only stars on a part are its members' reviews
  (Part reviews, below; Carza never invents a rating); the line about the vehicle is in the cards'
  words ("Listed for your 2019 Subaru WRX": Carza lists a part for a car, it doesn't check the fit;
  "Fits any car" only where the catalog lists the part for every car, with the years where it has
  them); the tabs are Details, Fits and, where someone sells the part, Sellers; where nobody does,
  the main button is "Find prices online", the shopping search My Garage already offers; "I have
  this" puts a part listed for the vehicle on its build, as My Garage does; the X goes back to All
  parts; every card in the store opens its part.
- **Sellers' photos** (Mahdy, 2026-12-16; "photos come from the sellers" is the answer above, and
  asked how, Mahdy said yes to "up to 4 photos per part per seller, the lowest-priced seller's
  photos show on the part's screen (in the same picture box), photos appear right away because the
  business is already approved, and you can take a single photo down") — an approved parts business
  adds its own photos to a part it has a price on, in Parts Tools → Prices: 4 at most. On the part's
  screen the photos of the seller whose price leads fill the picture's place, which keeps its size.
  They show as soon as they are added: Carza doesn't look at them first. A Carza admin takes a
  single photo down on the shop's review page, and nothing else of the shop goes with it. Where the
  seller whose price leads has no photos the picture's place shows the part's category, even when
  another seller has some: one seller's photos are never put beside another's price (Mahdy's answer
  the same day, over showing the other seller's photos). Claude's reading, waiting for Mahdy's word:
  anyone on the shop's team adds, orders and removes photos, as for its prices; the photos belong to
  the shop's price on that part, so they are seen exactly when the price is (not while the shop is
  paused or suspended) and go with it, files and all; the first photo is the cover, shown small
  beside the seller's name and price in the Sellers tab and on the shop's page; in the picture's
  place photos are swiped left and right, and each is shown whole, never cropped; the store's cards
  still show the category, not a photo; Carza only removes a photo (it never adds or changes one),
  the file is deleted, the shop's record says Carza removed it, and the shop is not told by message;
  a member reports the shop, not one photo; photos are JPEG, PNG or WebP, shrunk in the browser like
  every photo on Carza; what Carza sells itself keeps Carza's own picture. The database enforces who
  may add photos and how many (`supabase/migrations/20261216190641_part_offer_photos.sql`).
- **Sold by Carza** (Mahdy, 2026-12-16: "Add this air freshener as featured in the parts section,
  sold by Carza. Price: $9.99") — Carza sells products of its own in Parts. The first is its hanging
  air freshener, at $9.99, shown with the picture Mahdy sent. It is featured at the front of Parts
  and marked "Sold by Carza". Mahdy's answers the same day: until the cart works its main button
  says "Coming soon" and does nothing; its scent is named "Original"; and its "Featured" card is
  the first thing under the Selected Vehicle card, above the parts featured for a member's own
  vehicle. Carza takes no orders and no payment for it before the cart works end to end (the entry
  above). Claude's reading, waiting for Mahdy's word: a product Carza sells is a part of the
  catalog with Carza's price and Carza's own picture on it (`parts.carza_price_cents`,
  `parts.photo`, a file in `apps/web/public/catalog`), so a new product, price or scent is a
  migration; "Featured" is on the front of Parts only; wherever a card shows Carza's price it says
  "Coming soon" too; the air freshener is on the Interior shelf, listed for every car; a parts
  business can't put a price on what Carza sells (the database refuses it); My Garage's "Parts
  that fit" leaves it out, because that list sends people to other stores; it has no "I have this"
  before it goes on sale; the Terms still say "Carza does not sell parts", which stays true until
  Carza takes an order, and they change (with Mahdy's approval) before the first one.
- **Part reviews** (Mahdy, 2026-12-16: "Reviews for parts at the bottom") — members review the
  parts in the catalog, and a part's reviews are at the bottom of its screen. Mahdy's answer the
  same day: any signed-in member reviews a part once, with 1 to 5 stars and an optional comment;
  the part shows its average and how many reviews it has; and a review is marked when its author
  has that part on a car in their garage. Carza never shows a rating a member didn't give, and
  never writes, buys or rewards a review. Claude's reading, waiting for Mahdy's word: a visitor
  reads reviews and is asked to sign in to write one; a member changes or deletes their own, and a
  changed one says "Edited"; the average also sits under the part's name once there is a review,
  and nowhere else yet (not on the store's cards); the mark names the car ("On their 2019 Subaru
  WRX") from the member's own build list, which Carza doesn't check; a comment is up to 1,000
  characters, with no photos; a part's screen lists the newest 50, the member's own first; a member
  reports someone else's review as they would a post, and can block its author; Carza takes a
  review down from the report (there is no "remove" on the part's screen), and reads every review
  to do it, whoever has blocked whom; Carza's own accounts (the official account and admins) don't
  review parts, as they aren't ranked on the game's board; nobody on the team of a business that
  sells a part reviews that part; what Carza sells itself takes no reviews until it is on sale (the
  change that brings the cart has to open them); one member writes or changes reviews 20 times an
  hour and 60 a day at most; a member's reviews are in "Download your data", and go when their
  account is deleted. The database enforces who may review what
  (`supabase/migrations/20261216081250_part_reviews.sql`).
- **What a block doesn't hide from Carza** (Claude's reading, 2026-12-16, waiting for Mahdy's
  word) — a block hides two members' posts, reels and events from each other. It never hides them
  from Carza: an admin reads every post, reel, event and part review, whoever has blocked whom.
  Carza takes reported content down by an admin removing it, and before this a member who blocked
  Carza's admin account had put their own posts out of its reach. So an admin account's own blocks
  don't hide posts, reels or events from that account either; a block still stops likes, replies,
  follows, RSVPs and messages across it, for admins as for anyone
  (`supabase/migrations/20261216104750_carza_reads_past_blocks.sql`).
- **Report alerts** (Mahdy, 2026-12-23: "Yes, build all three", to report alerts, suspending a member
  and the sign-in retry) — Carza's admins are told when a member reports something. Claude's reading,
  waiting for Mahdy's word: every admin is told except one who made the report, in Notifications, on the
  devices they turned alerts on for, and by email; the alert names the kind of thing and the reason ("A
  member reported a post: Spam"), never who reported it or what it says, and opens Reports; a thing
  reported again for the same reason while its reports are still open makes no new alert (its card in
  Reports has every reason, and what each member wrote); on a phone a new alert takes the last one's
  place; the email goes once an hour at most, so that reports can't use up the emails Carza can send in a
  day; an admin can't mute it. The database decides who is told
  (`supabase/migrations/20261223190500_report_alerts.sql`).
- **Image removal** (Mahdy, 2026-12-25: "Yes", to a public page where anyone can ask Carza to take down an
  intimate image shared without their consent) — `/image-removal`, open to everyone in every build, with no
  account needed. Claude's reading, waiting for Mahdy's word: it asks who is shown, where it is, a name (the
  signature), an email address and a good-faith statement, and answers with a reference; Carza has 48 hours;
  every admin is told as for reports, under the same rules; the requests are at the top of Reports, oldest
  first, with the time left, "Write to them" (from the admin's own mail) and "Take down", which takes an
  address on Carza (a post, reel, event or profile, or one picture's own), names everything that would go,
  replies with a photo and identical copies with the posts and profiles they are on too, and takes down
  what the admin leaves ticked, with the resized copies the app had made of it; an admin closes a
  request with what was done, and it stays on record; it can't be closed while something that was
  taken down for it, or a resized copy of a picture, may still open (Mahdy, 2026-12-28: "Yes", to Carza
  checking that before a request is closed; Claude's reading: videos too; for two minutes after a takedown
  nobody can tell yet; "It's down" is refused too while a picture that the request names by its own address
  is up, or while nothing was taken down and what it names is up; and what stays up on purpose may open,
  with "Not taken down"), and the screen says what to do then; the
  image itself is deleted then, also where a report had taken it down before, except where the person shown
  was under 18, by the word of the request, of another one about the same thing or of the admin, when it is
  kept privately for the authorities; a report about something with an open request says so, and it is taken
  down from the request; Carza doesn't tell whoever shared the image who asked; ten requests a day from one
  network address; the page is linked from the policies, the account menu, the Community Guidelines and the
  report sheet (under "Harassment, hate or nudity", with the link filled in). The database decides who reads
  a request and who closes it
  (`supabase/migrations/20261225002619_image_removal.sql`).
- **Application alerts** (Mahdy, 2026-12-23: "Fix everything", to a list that had "Nobody at Carza is told
  when a dealership applies") — Carza's admins are told when a dealership, a service shop or a parts shop
  applies. Claude's reading, waiting for Mahdy's word: the same three ways as report alerts and under the
  same rules (not the admin who applied themselves, one email an hour at most, can't be muted); the alert
  names the business ("Harbor Motors applied as a dealership.") and opens its application, while the email
  leaves the name out, since nobody has checked it yet; they are told again when a dealership adds its
  first document, unless the last alert about it is still unread (Carza can't approve one without a
  document), and when an application comes back with what Carza asked for; a change the applicant makes
  while Carza is still looking is no alert. The database decides who is told
  (`supabase/migrations/20261223224105_application_alerts.sql`).
- **Local first** (Mahdy, 2026-12-12) — Carza asks for a member's location and shows them the
  service shops and dealers near them first, with nationwide searches as an option. Mahdy's answers
  the same day: members are asked when they join (visitors who are not signed in are not asked);
  local means within 50 miles; where nothing is for sale near someone, they see the whole list with
  a line saying so. Members who joined before Carza asked are asked once on the Marketplace, with
  "Not now" (Mahdy, the same day). Claude's reading: the question is setup's "Where do you drive?"
  step with "Use my location"; the Marketplace asks any member with no place saved, so one who
  skipped the question in setup is asked once more there; and a device's position is rounded to
  about a kilometre before it is used, to find the nearest ZIP code, and Carza stores none of it.
- **Without an account** (Mahdy, 2026-12-14) — the Marketplace (Cars, Parts, Services) and News can
  be viewed without a Carza account (News is part of Community's feed since 2026-12-18, with its time
  limit, below). A visitor who taps a section that needs an account gets a
  prompt saying so, with a Join Carza button that opens the Join page and a smaller Sign In link
  (Mahdy's choice the same day, over sending the button to the Sign In page). The prompt shows on
  the Profile tab (and on My Garage's, until Events took its place on 2026-12-20). Community was the
  third until 2026-12-17, when Mahdy opened it to
  visitors: "Visitors will be able to view the community page for a certain amount of time, however if
  they try to like, comment, or share anything Carza will prompt them to make an account or sign in",
  and chose 5 minutes, starting over every day. Claude's reading, waiting for Mahdy's word: the time
  is counted on the visitor's device while a screen where they browse Community is open and in sight
  (the feed, News, the events list, the reel player, builds, search and tags; the events list stays
  counted as a tab of its own, since 2026-12-20); then those screens
  are covered by "Keep browsing Community" with Join Carza and Sign In, while the tabs and the
  Marketplace stay open; a single event or post opened from its own link stays open, so an invitation
  someone shares still works; and liking, commenting on, sharing or following anything in Community
  (posts, reels, events) asks a visitor to join straight away, whatever the time. The launch app keeps
  its earlier ways.
  The first welcome screen's "Browse as guest" opens Community (the welcome design, below; it was
  "Continue as guest" before 2026-12-20, and "Browse without an account" to the Marketplace before that). Claude's reading: Coastal Drive stays open
  to visitors, as it was, and so do a
  profile, a single event and a single post opened by their own address (a reel opens the reel player,
  which counts toward the 5 minutes); whatever acts inside a page (a message to a dealer or a shop, a
  test drive, saving a car) asks the visitor to sign in, and signing in brings them back to the page
  they were on.
- **Private listings** (Mahdy, 2026-12-14) — members list their own cars for sale in Marketplace →
  Cars, next to dealers' cars. Mahdy's answers the same day: only members with the blue badge can
  sell; up to 5 cars at once; a buyer reaches the seller through Carza messages, and the seller may
  also show a phone number. Claude's reading, waiting for Mahdy's word: the official account's white
  badge counts too; a draft or a paused car is one of the 5; a car needs a photo to be put on sale;
  listing is free; the listing shows the ZIP code's city, never an address, and its distance is
  measured from the middle of that city, the same for every member's car there, so that it tells
  nobody more than the city's name does (Mahdy's OK, 2026-12-22;
  `supabase/migrations/20261222184657_listing_place_by_city.sql`); the
  phone number is shown to signed-in members while the car is on sale, not to visitors, up to 20
  different cars' numbers a day for one member, and Carza forgets it when the seller ends the
  listing; "Message seller" is an ordinary message between the two members that names the car; no
  test drives or stock numbers for a member's car; taking a member's badge back pauses their cars;
  a Carza admin can remove a member's car from its page; a member who also works at a dealership
  can sell their own car like any other member, but "Sell your car" is not offered inside a
  business's login. The database enforces who may sell and how many
  (`supabase/migrations/20261214090522_private_listings.sql`), whatever the screens offer. Never
  build a way to ask for the badge in order to sell.
- **A car's photos go with the car** (Mahdy, 2026-12-26: "Yes", to deleting a car's photos when the car
  is removed) — when a member removes their car, or a dealership deletes one, its photos are deleted.
  Claude's reading, waiting for Mahdy's word: the question before it says so; a draft's photos too; the
  photos of a car that Carza removes itself are kept privately, as those of a post it takes down are; a
  sold car keeps its photos, since its page stays up and says it was sold, and so does a paused one or one
  whose business is suspended, since it can come back.
- **Importing a dealer's list of cars** (Mahdy, 2026-12-23: "Fix everything", to the self-test of
  Dealer Tools, which had found that cars had to be typed in one by one) — a dealership adds many cars
  at once from a CSV file, which a spreadsheet or its own dealer system saves (Inventory, Import a
  list). Claude's reading, waiting for Mahdy's word: every row is checked first and the screen says what
  is wrong with one; the good rows are added and a bad one doesn't stop them; the cars arrive as drafts,
  so nothing is public until the dealer puts it on sale; each needs a stock number, year, make, model,
  mileage and price, and the rest is optional; a car whose stock number the dealership already has is
  left as it is (importing never changes a car); 500 cars at a time; no photos (they are added on each
  car's page); an Excel workbook has to be saved as CSV first; anyone on the team can import, as they
  can add a car.
- **Private events** (Mahdy, 2026-12-20: "Users need the option to host private events that are
  invite only") — a host can make an event private: only the host, the people invited and Carza see
  it. Mahdy's answers the same day: people get in both ways, the host picks members and may also
  share a private link; the host makes up to 3 guests admins, who invite people too; and someone not
  invited who opens the event's address sees a locked page. Claude's reading, waiting for Mahdy's
  word: the locked page says "Private event" and who hosts it, nothing else; admins invite, remove
  guests (not other admins) and turn the private link on or off, and only the host edits or cancels
  the event and picks admins; 500 guests at most; joining with the link needs a Carza account, and a
  link turned off and on again is a new one; someone the host or an admin removed can't come back by
  the link, only by a new invite; a guest can leave, and leaving or being removed takes their RSVP
  with it, while what they posted stays theirs to see and delete; an invite is a notification (and a
  push, under Settings' Events switch); the event, its RSVPs, its discussion and the likes on it are
  seen only by the host, the guests and Carza's admins (who read it to moderate, and don't RSVP or
  post), and never in search engines, the sitemap or a share card; an event made private keeps
  everyone already going (500 at most) as its first guests; a block between a guest and the host
  takes the guest off the list; the cover photo is stored like every picture on Carza (anyone
  holding its exact file address can open it). Invited events are found from the notification, and among Upcoming and Going as any
  event is; the events list has no tab of its own for them. The Privacy Policy says so (Mahdy approved
  its sentence on 2026-12-20: "Add the line"). The database enforces who sees and does
  what (`supabase/migrations/20261220204213_private_events.sql`).
- **News**, **My Garage** (Collections for approved Creators, decided 2026-12-07) and **Profile** (your own).
- **Reels on a profile** (Mahdy, 2026-12-22: "on profiles as well reels need to show underneath
  collections on the main page") — the main page of a profile shows its reels under Collections.
  Claude's reading, waiting for Mahdy's word: a member with a garage has them under the garage in the
  same way; newest first, 30 at most; a profile with no reels shows nothing there; your own has
  "+ Post a reel" at the end of the title's row; the Reels tab behind Posts stays.
- **Sending posts** (Mahdy, 2026-12-22: "Allow users to send posts to people they follow") — the
  paper plane under a post opens a sheet with the people the member follows: search, pick one or
  several, add a note if they like, Send. Copy link and the phone's share menu are at its bottom.
  Mahdy's answers the same day: the paper plane opens it, and posts, reels and events can be sent (a
  reel from its Share button, an event from its page). It arrives in Messages.
  Claude's reading, waiting for Mahdy's word: up to 10 people at a time, and it goes to all of them or
  to nobody; they don't have to follow back; the people the member has the newest messages with come
  first, then the rest by name; it arrives as a card that opens it, with the unread mark every message
  has and no alert (messages between members have none); each side sees of it what they may see
  anywhere else, so a post that is gone, or that a block hides from the reader, "isn't available";
  comments and replies are sent as posts are; a private event has no Share button, and a post in its
  discussion opens only for the people invited; the limits on messages count here too (10 new
  conversations an hour); what was sent is in "Download your data" and in a report to Carza; a visitor
  is asked to join, as before. The database enforces who can send what to whom
  (`supabase/migrations/20261222235205_share_in_messages.sql`).
- **3D models in Collections** (Mahdy, 2026-12-15) — the featured vehicle of a Creator's collection
  can have a 3D model. Its photos show first; "View in 3D" opens the model full screen (Mahdy,
  2026-12-16: "Once a user clicks view in 3D, the interactive hub should be full screen"; it opened
  in the photos' place before), where a drag turns it all the way round and a pinch zooms, and
  "Photos" goes back. The model stands on the light grey studio background of the design team's
  reference picture, with the vehicle's make and model at the top right and the Carza logo at the
  bottom right (Mahdy, the same day). The list of vehicles under it stays photos only. Carza
  supplies the model: a Creator doesn't upload one, and never build a way for them to. A Carza admin
  attaches the file on the collection's page, where it waits until an admin publishes it, and can
  take it back or remove it. Only a published model is shown, and only to people who can see the
  vehicle. The files are private (`vehicle-models`) and never go in this repository. The first is
  the blue Huracán EVO. Claude's reading, waiting for Mahdy's word: an admin can open a model before
  it is published, to check it; a vehicle with a published model says under it that the model is
  Carza's visual reconstruction from the photos; replacing a published model takes 3D off the
  vehicle until the new file is published; the studio background is the same light grey in dark
  mode, as the photos' own backdrop is; the make and model are cut from the vehicle's name, which is
  one line in its owner's own words (the first word is taken for the make, the first two for makes
  written that way; a name that starts with a number has no make line; and a long name is set
  smaller, never cut short); the title and the logo are on the background, behind the car, so the
  car passes in front of them when someone zooms in; full screen means the whole window, over the
  app's own header and tab bar (a phone's browser keeps its own bars: an iPhone doesn't let a page
  hide them, and from the Home Screen there are none); the screen opens at once, shows the model
  arriving with Cancel, and closes by itself if the model fails, leaving the photos and "Retry 3D";
  "Photos" and "Reset" are at its bottom left, and Escape goes back too; turning the phone on its
  side keeps the view and re-frames the car; a model file has to be one whole, plain .glb (nothing
  outside the file, no Draco, Basis or Meshopt packing), so that opening it has a browser talk only
  to Carza's site and Carza's own storage, and the viewer never fetches a decoder from another
  company.
- **Putting a car right in Dealer Tools** (Mahdy, 2026-12-23: "Fix everything", to a list that had "A
  recorded sale can't be corrected", with the proposal to ask first and to let owners and admins undo a
  sale; "A car that has been on sale can't be deleted"; and "The same VIN can be listed twice without a
  warning") — Record Sale asks once more, naming the car, the place and the price, before it saves; and
  the owner or an admin can undo a sale on the car's page. Claude's reading, waiting for Mahdy's word: an
  undone sale leaves the car paused, comes off the numbers, and stays in Listing Activity with the undo
  under it; the owner or an admin deletes a car that has been on sale, for good (staff pause it; drafts
  are anyone's on the team to delete, as before): it leaves the Marketplace and the inventory, open test
  drives for it are cancelled, its stock number is free again, and the database keeps what happened to
  it; a car Carza removed leaves the inventory too, with a line in Listing Activity; and a VIN that is
  already on a car the dealership has now is refused, with that car's name and stock number (a sold or
  deleted car doesn't count, so a car can come back; its old sale can't be undone while it is back). The
  database decides
  (`supabase/migrations/20261223230000_car_corrections.sql`).
- **Dealer Tools** — dealer login and application, Carza approval, inventory, leads, test drives,
  staff, dealership settings, analytics and the audit log. Production has real dealers'
  inventory now (the first went up on 2026-12-12): never put a real dealership's name or data in
  this repository. No offers on cars (Mahdy, 2026-12-12:
  dealers would face too many spam offers): a buyer messages the dealer or asks for a test drive.
  Don't build offers back. Dealers enter from the first welcome screen
  only: nothing dealer-only goes in the consumer tabs or on Community. There is no role picker; the
  server checks membership, role and Carza approval on every dealer action. Community in a dealer login
  opens on the feed: a member's setup waits for the person's first visit as a member (Claude's reading of
  Mahdy's "Fix everything", 2026-12-23). The dealer login keeps every
  dealer tool as it is and also has Marketplace, Community and News (Mahdy, 2026-12-10). Built as three
  tabs inside the dealer login, `Dealer Tools | Marketplace | Community` (News is part of Community's feed
  since 2026-12-18), until the dealer exits or signs out; the order, and leaving Events (out of
  Community since 2026-12-20), Profile and Coastal Drive out of it, are Claude's reading and wait for
  Mahdy's word on the preview. The members' tabs don't change.
- **Test drives and the bell in Dealer Tools** (Mahdy, 2026-12-23: "Fix everything", to the self-test
  of Dealer Tools, which had found that a dealer couldn't write to a buyer who only asked for a test
  drive, that the alerts didn't say who, which car or when, and that Dealer Tools had no bell) — every
  test drive has a Message button, the alerts say it, and the bell is at the top of the business's
  screens. Claude's reading, waiting for Mahdy's word: the message goes into the buyer's one thread with
  the dealership about that car, which it opens when there is none, so it is among the Leads (as In
  progress) and in the buyer's Messages, where they can answer; it counts as an inquiry on Performance
  once the buyer has written in it; anyone on the team can write, about any test drive that was asked
  for, one that is over, declined or cancelled too, and such a thread counts toward the new conversations
  one person can start (10 an hour, 30 a day); nobody can write to a suspended member; the alerts name
  the buyer, the car (year, make and model) and the time, in the dealership's own time zone, in the app
  and on the phone, while the email leaves the buyer's name out (it is whatever the member typed);
  suspending a member takes the alerts about them away, as everywhere; the bell opens the same
  Notifications page as everywhere, with that person's own alerts as a member in it too, and an open
  conversation, which has a header of its own, goes without it; the service and parts businesses have it
  as well; a test drive can be put a year ahead at most.
- **The first welcome screen** (Mahdy, 2026-12-21, with the Carza_Ignition package; it replaced the
  Carza_Welcome_Minimal screen of 2026-12-20, and the Showroom, Crimson Pearl and two-car road designs
  before it) — the signed-out home, white in light mode and black in dark: the CARZA logo, "CARS ·
  CULTURE · COMMUNITY", a sun/moon switch and the red "Tap to START" dial, and nothing else. START
  plays the package's press, red sweep and iris (`components/landing/ignition-motion.ts`, its
  `ignition.js` ported), then opens Sign in, with Join Carza | Business Login and Browse as guest under
  it. Mahdy's answers the same day: Sign in asks for the email and the password on the same screen
  (the package asks for the email alone), with Keep me signed in, and Continue with Google is on that
  screen too. Join Carza asks for an email and opens the Join page with it filled in. Business Login
  opens the package's sheet: Dealer, Service or Parts (Dealer first) and a work email; Continue opens
  that kind's login page with the email filled in, and the password and every check stay there. The
  kind only decides which page opens: the account decides what anyone may do. Back, or Escape, goes
  from Join or Business login to Sign in without playing START again, and from Sign in home to START.
  Reduced motion opens Sign in at once. The logo is the official file (the package's is the same file;
  in dark mode it is drawn optically thinned, as the package does) and the type is the app's Inter, as
  the package's. Claude's reading, waiting for Mahdy's word: the sun/moon is the same choice as
  Settings' Appearance (Settings keeps System); Browse as guest goes to Community, as before; an email
  reaches the next page in memory, never in storage or the page's address (a reload loses it); "Already
  a member? Sign in" on Join keeps the address typed; the launch build has no Business Login and no
  Browse as guest (Join Carza alone under Sign in); the first-visit cookie notice sits at the foot of
  the START screen, and Sign in and Join have the policies at their foot, as the sign-in pages do (the
  Minimal screen's More options, with Appearance and Privacy, is gone, as the package has none); the
  "Keep me signed in" box keeps its state through a visit to Join or Business login; the phone's
  Back (and the browser's) steps back through Sign in, Join and Business login as the on-screen Back
  does, and Back from the Join page or a business login comes back to the screen it was opened from.
- **The Services page** (Mahdy, 2026-12-29, with a design package for it) — Services opens on "Find a
  service": the place, a search box and six tiles, two to a row, each a picture over its name. The
  pictures are the package's, used exactly as supplied and never tinted, inverted or redrawn: brushed
  metal in light and in dark, with a white spray bottle, a neon yellow towel and red film as the only
  colour. The names are the package's too: Auto Repair, Body & Paint, Auto Detailing, Tires & Wheels,
  Tint & Wraps, Towing & Roadside. What is stored and each service's address stay as they were. Claude's
  reading, waiting for Mahdy's word: a service has the same name everywhere it is named (its own page,
  shops' pages, applications, Service Tools); the box finds the shops Carza has approved by the words for
  a service ("oil change", "tint"), by a shop's name, by what its description says and by its place;
  what it finds takes the tiles' place, and the × or Escape brings them back; it looks within 50 miles of
  the place shown, and where nothing there matches it shows shops everywhere, with a line saying so,
  while a distance the viewer picks is kept to for that search; "Near me" opens a ZIP code box with "Use
  my location" beside it, and only that asks for the phone's location; a member's home is never put in a
  link; the featured shops stay under the tiles; and in dark mode this page is pure black, bars and all,
  where the rest of Carza is nearly black. The database does the searching
  (`supabase/migrations/20261229080452_search_service_shops_typed_text.sql`).
- **Service and Parts logins** (Mahdy, 2026-12-10) — service shops and parts businesses get their own
  logins, beside Dealer Login under the first welcome screen's "Business login" (above) and nowhere
  else. One business can hold
  Dealer, Service and Parts under the same login and team; Carza approves each kind separately, and
  nothing is public before that. Built so far: the owner of a business Carza has already approved
  for something adds a service shop or a parts shop to it, from its Settings or signed in at the
  Service or Parts door. Adding Dealer to a business that began as a shop is not built, and a
  business with nothing approved yet applies as a new one (both Claude's reading; they wait for
  Mahdy's word). An approved service shop is listed under its service categories and
  area with hours, phone and website, can edit or pause its listing, and members can message it inside
  Carza (the shop's team answers from one inbox, as dealers do for leads). The Services page (above)
  shows featured shops under the kinds of service (Mahdy, 2026-12-13). Which shops are featured is
  Claude's reading and waits for Mahdy's word: shops Carza has approved, six at most, the nearest first
  within 50 miles of the viewer; where none is that near, shops everywhere with a line saying so; where
  Carza knows no place for the viewer, shops everywhere by name. Nothing marks a shop as featured, so nobody picks them by hand. A service
  shop's listing has a portfolio: photos and videos of its work (Mahdy, 2026-12-13). Claude's
  reading: its owner and admins add, order and remove them in Service Tools; 24 items at most; a
  video under a reel's rules (1 GB, 3 minutes); no portfolio for parts shops or dealers (a parts
  shop's photos of the parts it sells are a different thing: Sellers' photos, above). An approved
  parts business:
  see Marketplace above. Only approved businesses are ever called verified (a member's verified
  badge, above, is a separate thing). Sample shops live only in
  the local seed and staging fixtures, never in production. A shop's dashboard is headed with its own
  company's name, "Tint Citi's Dashboard" (Mahdy, 2026-12-11); a dealership's stays "Dealer Dashboard"
  until Mahdy says otherwise (Claude's reading: the request was about the service and parts logins).
- **Views of a car** (Mahdy, 2026-12-23: "Fix everything", to the self-test of Dealer Tools, which had
  found that views counted signed-in members only) — a dealer's view counts include people without a
  Carza account. Claude's reading, waiting for Mahdy's word: they count once a day per car for each
  internet connection, so people who share one count as one and the number is never made up; search
  engines don't count; a dealer's own team counts when it looks without signing in; the network address
  itself is never stored, only a scrambled code of it for that day, deleted the next night, and the
  Privacy Policy says so (a sentence that waits for Mahdy's OK). Members' own cars for sale are counted
  the same way. The database counts, and only the server may ask it to
  (`supabase/migrations/20261223234000_visitor_views.sql`).
- **The iPhone app** (Mahdy, 2026-12-26: "Yes, fix the text boxes and update the iPhone app", to bringing
  the parked app up to today's Carza without publishing anything or sending anything to Apple) —
  `apps/ios`: a small app in Swift that shows www.carzaapp.com and adds what a website can't do on an
  iPhone. Nothing goes to Apple without Mahdy's word. Claude's reading, waiting for Mahdy's word: it has no
  packages and no screens of its own, so what changes on the site changes in the app; iPhones only, from iOS
  17.4; it adds a screen for no connection, swiping back, pulling down to refresh, files, links to Carza that
  open in it, a like that can be felt, and an event that goes to the phone's calendar through iOS's own
  screen; its alerts come from Apple and follow a browser's rules (they belong to whoever is signed in, and
  signing out stops them), and until Carza has an Apple developer account Settings says they aren't in the
  app yet; it offers Google only once Sign in with Apple is on too, as Apple asks of apps; and `/support`, a
  page open to everyone that the App Store asks for, is linked from the policies and the account menu. The
  database keeps an iPhone as one more of a member's devices
  (`supabase/migrations/20261226040820_iphone_alerts.sql`).
- Light / Dark / System themes stay.
- **The CARZA logo** (Mahdy, 2026-12-12): wherever the name is shown as a logo or a header, it is the
  official logo file (`apps/web/public/brand/carza-logo-black.png` on light, `carza-logo-white.png` on
  dark, drawn by `components/brand/wordmark.tsx`), never the name set in type. Running text keeps the
  name as text. It is Carza's only logo (Mahdy, 2026-12-26: "This logo graphic of the car needs to be
  wiped, only the "CARZA" logo should be used"): the line drawing of a car that stood for Carza is gone
  from every screen and from the icons (the browser's tab, the Home Screen, alerts), which show the
  word, white on black. Don't bring the drawing back.
- The source of truth for tabs and sections is `apps/web/src/components/layout/nav.ts`; the route map is
  `docs/ARCHITECTURE.md` §1.2.

**Out of the app:** offers on cars (above). Their tables and functions are still in the database,
where nobody can make, answer or read one through the API, until Mahdy says to drop them. Sample
dealers, cars and view counts live only in the local seed and in staging fixtures, never in
production.

Do NOT build other features or "prepare" for them with speculative code. Keep schemas extensible, nothing more.

Launch strategy: **one metro first, then national (one country).** Never hardcode a city. Location/radius matters (nearby events), not an afterthought.

## Stack
- Monorepo: **pnpm + Turborepo**
- `apps/web` — **Next.js (App Router) + TypeScript (strict) + Tailwind + shadcn/ui**. The launch app (Feed, Reels, Events, Garage) and the full app behind the full-experience flag (Marketplace, News, Parts & Services, Dealer Tools).
- `apps/ios` — the iPhone app (Swift, no packages): the site in a window of its own. See its README.
- `apps/mobile` — Expo (React Native). **Not yet. Do not create.**
- `packages/shared` — Zod schemas, types, pure business logic (must be reusable by mobile later)
- `packages/db` — generated Supabase types + typed query helpers
- `supabase/` — migrations, seed, config (Supabase CLI)
- Backend: **Supabase** (Postgres, Auth, Storage, Realtime, Edge Functions)
- Hosting: **Vercel**
- Email: **Resend**
- Tests: **Vitest** (unit/integration), **Playwright** (e2e)

## Hard rules
1. **Security first.**
   - Every table has **RLS enabled** with explicit policies. No exceptions.
   - The `service_role` key is NEVER used in client code or anything shipped to the browser. Server-only, and only when RLS genuinely can't express the rule.
   - Every Server Action and Route Handler verifies the user (`supabase.auth.getUser()`) and authorizes the action. Never trust IDs from the client.
   - Validate ALL input at the boundary with Zod (from `packages/shared`).
   - Never read, print, or commit `.env*` files or secrets. Use `.env.example` for variable names.
2. **Database changes only through migration files** in `supabase/migrations/`. Never change schema through the dashboard or MCP. After a migration, regenerate types into `packages/db`.
   **Migrations go live before the code that needs them.** Merging to `main` deploys production, so a PR
   that adds a migration merges only after that migration is applied to the production database (with
   the owner's OK). Write migrations so the currently deployed code still works after they run (add
   before you drop; drop in a later PR).
3. **Mobile-ready:** business logic and validation live in `packages/shared`, not inside React components.
4. **TypeScript strict.** No `any`, no `@ts-ignore` without a comment explaining why.
5. **Small, focused changes.** One feature or fix per branch/PR. Branch names: `feat/...`, `fix/...`, `chore/...`. Conventional commits.
6. **Ask before** adding a dependency, changing the stack, or touching auth/payment flows.
7. **Less code wins.** Prefer deleting/reusing over adding. No premature abstraction.
8. Never push to `main` directly. Never force-push. Never run destructive commands against a linked remote database.

## Commands
- `pnpm dev` — run web app
- `pnpm typecheck` / `pnpm lint` / `pnpm test` / `pnpm test:e2e` / `pnpm build`
- `supabase migration new <name>` — new migration
- `supabase db reset` — reset LOCAL db + seed
- `pnpm db:types` — regenerate Supabase types

## Environments
- Supabase: `carza-dev` (connected via MCP, read-only) and `carza-prod` (never touched by Claude).
- Vercel: Preview deploys per PR, Production from `main`.

## How to work
- New feature → use the `build-feature` skill.
- Bug → use the `fix-bug` skill (reproduce with a failing test first).
- Schema change → use the `db-migration` skill.
- Before opening a PR → `/ship`.
- Delegate to agents: `debugger`, `code-simplifier`, `security-auditor`, `test-writer`, `code-reviewer`, `db-architect`.

## Definition of done
Typecheck, lint, tests, and build pass. RLS policies exist and are tested for any new table. Security auditor found no high/critical issues. Code simplifier pass done. PR opened with a clear description.

# Carza for iPhone

A small app in Swift, without packages, that shows www.carzaapp.com in a window of its own and does around it
what a website can't. It has no screens of its own, so what changes on the site changes in the app, without a
new version in the App Store. iPhones only, from iOS 17.4.

| What the app adds              | Where                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| No connection                  | A screen that says so, with "Try again"                                                             |
| Getting around                 | Swiping back and pulling down to refresh, but not in the game                                       |
| A page that opens a new window | Carza's own over the app; another site in its own app, or else in Safari's window                   |
| Files                          | iOS's preview, with its ways to keep or send them; an event goes to the calendar (`NewEvent.swift`) |
| Alerts                         | `Alerts.swift`                                                                                      |
| Google and Apple sign-in       | In iOS's own window for it, then back to `/auth/callback` in the app                                |
| Links to Carza in other apps   | They open in the app                                                                                |
| A like                         | It is felt                                                                                          |

**Pages ask, the app answers.** `apps/web/src/lib/iphone-app.ts` lists what a page can ask for, and the end of
`Carza/SiteController.swift` answers it. People update an app late, so the site has to go on working with every
version that was ever in the App Store: add to what can be asked, and never change what an ask means.

**Alerts** are the site's: the app only gets the phone's address from Apple. How the site keeps it and sends to
it is in [ARCHITECTURE.md](../../docs/ARCHITECTURE.md), section 4.7.1.

## Tests

A pull request that touches this folder runs the app on a simulated iPhone, on GitHub's Mac
(`.github/workflows/ios.yml`), against a small site of the tests' own (`CarzaUITests/StandIn.swift`), and builds
it for a real one. What pages do inside the app is tested with the site (`apps/web/e2e/iphone-app.spec.ts`).

These tests can't swipe back (they can't in Safari either). Alerts from Apple, and links and sign-ins that come
back to the app, need an app signed with Carza's Apple account, on a real iPhone.

With a Mac: open `Carza.xcodeproj` and press Run. To show another site than the live one, set `CARZA_SITE` in the
scheme's environment, `http://localhost:3000/` for example.

## Once, before the first version

Keys go straight from Apple into Vercel and GitHub, never into a chat, a file here or an email. Each key file can
be downloaded only once.

1. **Apple Developer Program**, as CARZA LLC. The Team ID is under Membership details.
2. **Certificates, Identifiers & Profiles → Identifiers:** an App ID `com.carzaapp.app` with Associated Domains,
   Push Notifications and Sign in with Apple. Then **Devices:** the iPhone to try the app on, by its UDID, which a
   computer shows when the phone is plugged in (Finder on a Mac: click the line under the phone's name). Signing
   needs one registered iPhone, for TestFlight too.
3. **Keys:** one for Apple Push Notifications. In Vercel, project `carza`, Production only: `APPLE_TEAM_ID`,
   `APNS_KEY_ID`, and `APNS_PRIVATE_KEY` with the whole text of the key file. Once the site is published with
   them it sends alerts to iPhones, and says that the app is Carza's, which links and sign-ins need. Apple looks
   that up once a day.
4. **Sign in with Apple** for the site: [ARCHITECTURE.md](../../docs/ARCHITECTURE.md), section 3.5. Until it is on,
   the app doesn't offer Google either: Apple takes no app with only one of the two.
5. **App Store Connect → Apps → New App**, with the App ID from step 2.
6. **App Store Connect → Users and Access → Integrations:** a team key with the Admin role, which signing the app
   takes. It goes into an environment of its own, not into the repository's secrets, which every branch can read:
   in GitHub, Settings → Environments → New environment `testflight`, with Mahdy under Required reviewers and
   only `main` under Deployment branches. Its secrets: `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, and
   `ASC_KEY_P8` with the whole text of the key file.

## Sending a version

GitHub → Actions → iPhone app → Run workflow, on `main`, and approve it there. It signs the app and sends it to
TestFlight, where it can be put on a phone and tried. Nothing reaches the App Store by itself: a version is
picked and sent for review in App Store Connect. The version people see is `MARKETING_VERSION` in the Xcode
project; the build number counts by itself.

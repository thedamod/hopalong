# RYDE

RYDE helps people sharing a cab to or from BITS Hyderabad find each other. Campus rides, together. It’s a single Next.js app with shadcn/ui, Better Auth and Google OAuth, and Drizzle on PostgreSQL.

## Run locally

Use Node.js 22 or later and run these commands from the workspace root. The original reference checkout lives in `context/cabshare`.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. With no credentials, you can use the Hyderabad map and try matching against sample trips. Choose Secunderabad Junction with the default departure time for an example match.

## Connect PostgreSQL and Google

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to a PostgreSQL database.
2. Run `npm run db:migrate` to create the app and Better Auth tables.
3. Set `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` to a generated secret and your app’s origin. Create a Google OAuth **Web application** client and add `<BETTER_AUTH_URL>/api/auth/callback/google` as an authorized redirect URI. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Restart the dev server after changing environment variables. For production, apply the migrations to the target database and configure the same variables before building.

Google sign-in requires a verified BITS Hyderabad Workspace account (`@hyderabad.bits-pilani.ac.in`). Keep the OAuth client secret and Better Auth secret in the ignored `.env.local` file.

## Ride administration

Set `RYDE_ADMIN_EMAILS` to a comma-separated list of the verified BITS Hyderabad
Google account email addresses that should have admin access. Leave it empty to
disable the dashboard. Do not use a public `NEXT_PUBLIC_` variable. Restart or
redeploy after changing the allowlist; no database migration is needed.

Allowlisted users see an **Admin** link and can open `/admin`. The dashboard lists
published rides, organizers, departure times (IST), route stops, capacity and
confirmed/pending riders; past and cancelled rides remain available for review.
Admins can cancel upcoming rides or remove an individual pending/confirmed rider
after confirmation. Cancellation and revocation preserve records instead of
hard-deleting them. Revoking an accepted rider frees the reserved seat and stops
contact/chat access. All page and mutation access is checked server-side; regular
users and unverified accounts cannot access admin controls.

Run the allowlist tests with `node --experimental-strip-types --test tests/admin-access.test.mjs`.

## Account moderation

Set the server-only `RYDE_BLOCKED_EMAILS` production variable to the
comma-separated list of exact BITS Hyderabad email addresses to block.
Redeploy after changes. The list denies new sessions, rejects existing
sessions at every authenticated app entry point, excludes blocked accounts
from ride matching, approvals, contacts, messages and notification delivery.
Do not commit actual emails. Admins can expand **Blocked accounts** and
remove a listed account’s remaining rides and request-only trips. Removal
soft-cancels records to preserve an audit history, without deleting users or
other riders' records.

## Web Analytics

Enable Web Analytics for RYDE in its Vercel project settings. The root layout
includes the official Next.js Analytics component, excluding admin routes and
stripping query strings and fragments before sending events.

For the admin **Analytics** tab, configure `VERCEL_ANALYTICS_PROJECT_ID`,
`VERCEL_ANALYTICS_TEAM_ID` (for a team project), and a server-only
`VERCEL_ANALYTICS_TOKEN` in Vercel. Use a project-scoped access token for RYDE
with a limited expiry; never commit it or expose it as a `NEXT_PUBLIC_` value.
The tab uses the documented Vercel Web Analytics API, with 7- and 30-day
production traffic windows, unique visitors, page views and top pages. It
reports unavailable data rather than inventing values.

## Ride request emails

Set `SMTP_USER` to the sending Google account and `SMTP_APP_PASSWORD` to a
dedicated Google app password (requires 2-Step Verification; Workspace admins
may disallow app passwords). Use the official app-password page at
https://myaccount.google.com/apppasswords. Store the password as a sensitive
production environment variable in Vercel, not in Git. The application uses
smtp.gmail.com on port 465 with implicit TLS. No separate SMTP server is required.

After a join request commits, the server returns the result to the rider and
uses Next.js `after` to email the ride owner’s verified campus account.
Duplicate submissions do not send another email.
The email contains no phone number and links to an authenticated confirmation
screen. Merely opening an email link, including link scanners, never approves
or declines a request. The existing server-side owner and seat checks apply
when confirming. If SMTP is missing or delivery fails, the request remains
available in My rides; no automatic retry is attempted. An additive delivery
table claims each notification before invoking SMTP (and records acceptance).
The admin button **Email pending ride owners** verifies SMTP, then sends up to
ten previously unattempted requests that are still active. It reuses SMTP
connections and claims at most two deliveries at a time per batch. Repeat only
while more pending notifications are reported. Uncertain or failed deliveries
are kept for review. Apply migrations normally. On older deployments the
notification service also creates the table under a transaction lock.

## Matching and contact sharing

The BITS Hyderabad main gate is the campus endpoint. Riders choose a direction, an off-campus point, and a departure time in India Standard Time. Searches suggest rides with open seats departing up to **2 hours before or after** the selected time (inclusive), ordered by how close they are to the selected date and time. If no rides fall within that window, an unpublished search prompts the rider to post their own ride at the selected time. They can publish immediately or dismiss the prompt to see other upcoming departures along the same route, ordered by time proximity. All results travel in the same direction and have a stop within **3 km** of the off-campus point. The radius is measured straight-line. The map’s dashed line identifies the two endpoints.

After Google sign-in, the rider adds their phone number. Riders can post a ride from their search results and choose how many open seats to offer. Requesting to join sends the organizer a request for one seat. The organizer can approve or decline in **My rides**. An approval reserves a seat, and a declined request leaves availability as it was. Both riders can retrieve each other’s number after approval, until the hosted ride departs or either rider cancels. Phone numbers are never included in search results or the workspace feed.

The Drizzle migrations provision the new schema. Existing Supabase users and posts are not imported.

The inline picker supports both endpoints. Choosing an off-campus location in the campus field moves BITS Hyderabad to the opposite end of the trip. The map automatically requests a driving route through the selected locations in travel order and shows an estimated drive time and distance. Treat drive times as rough estimates because they use default road speeds without live traffic or pickup waiting time. Nearby matches can request OSRM driving times between the two off-campus stops, for each rider's direct journey, and for the shared journey in both stop orders. Local development uses the rate-limited FOSSGIS demo. Set `OSRM_URL` to an authorized car routing service for production. For an occasional non-commercial pilot, the public FOSSGIS instance uses a shared PostgreSQL rate limit across map routes and drive estimates. The service receives the selected coordinates for map routes and **Drive times** requests.

## Public transport

The planner uses published [TGSRTC bus GTFS](https://mobilitydatabase.org/feeds/gtfs/mdb-3361) and [Hyderabad Metro Rail GTFS](https://mobilitydatabase.org/feeds/gtfs/mdb-2457) schedules. It searches nearby stops and up to one transfer around the selected departure time. Walking access and transfer times are estimated from stop coordinates. The bundled archives were published in February 2026 for buses and April 2025 for metro. The campus bus uses the [BITS published 212 departures](https://www.bits-pilani.ac.in/hyderabad/campus-visit/) because the GTFS campus trips have implausible durations. The campus timetable supplies departure times only. Metro connections after the campus bus need a departure check at the station. No real-time delay or cancellation data is used.

Download replacement GTFS archives from the sources above and run `python scripts/import-transit.py bus.zip metro.zip` to update the bundled schedule. Contains data provided by Hyderabad Metro Rail Ltd.

## Map data

The map renders [OpenFreeMap](https://openfreemap.org/) vector tiles with MapLibre GL and Leaflet. It needs no API key or billing account. The integration follows the approach in the MIT-licensed [shadcn-map](https://github.com/tonghohin/shadcn-map/tree/47c8e9b) component, with the app’s existing shadcn/ui controls.

If tiles or WebGL are unavailable, the picker uses the bundled Hyderabad map. Both maps use [OpenStreetMap data](https://www.openstreetmap.org/copyright) via [OpenMapTiles](https://openmaptiles.org/).

Place autocomplete uses [Photon](https://github.com/komoot/photon) to look up OpenStreetMap names and addresses, with a bias toward Hyderabad. Local development uses Photon’s public demo for occasional searches. For production, set `PHOTON_URL` to a Photon instance you operate or have permission to use. Popular destinations and map pins remain available if search is offline.

## Network usage

Visible ride lists refresh every 15 seconds and chat refreshes every 4 seconds.
After one minute without interaction, the intervals increase to 60 and 20 seconds
respectively. Hidden tabs, offline browsers and offscreen ride lists pause polling.
Posting, requesting and responding to rides still refresh My rides immediately.

The server authenticates each feed request and returns an empty 304 response
when its contents match the client’s version. Conversations open with up to
20 recent messages and a 4 KiB budget for their UTF-8 text. Load earlier reads
up to 50 messages and 12 KiB of text per page. A single larger message always
comes through intact. Budgets exclude the inbox and JSON metadata.

Chat refreshes request missing sequences, including late commits. If only the
open conversation changes, the response updates that inbox row. A gap larger
than the window starts a fresh page with a cursor into the earlier history.
Sending returns a timestamp and sequence, so the client can display the text
it just submitted without downloading it again.

The home page loads dialogs and match details on demand. My rides uses a
per-rider feed that keeps the last successful result during a failed refresh.

Successful map, place and timetable lookups can be reused in memory for ten
minutes. Map routes use full-resolution polyline6, and the fallback image loads
only if the live map fails. Each warm instance can reuse an admin traffic report
for up to one minute. Private feeds and sessions stay out of shared caches.

## Checks

```sh
npm run lint
npm run typecheck
node --experimental-strip-types --test tests/*.test.mjs
npm run build
```

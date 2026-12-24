# HopAlong

HopAlong helps people sharing a cab to or from BITS Hyderabad find each other. It’s a single Next.js app with shadcn/ui, Better Auth and Google OAuth, a TanStack DB workspace, and Drizzle on PostgreSQL.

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

## Matching and contact sharing

The BITS Hyderabad main gate is the campus endpoint. Riders choose a direction, an off-campus point, and a departure time in India Standard Time. Searches return upcoming rides in the same direction within **30 minutes** and **3 km** of the off-campus point. The radius is measured straight-line. The map’s dashed line identifies the two endpoints.

After Google sign-in, the rider adds their phone number. A rider can post a trip or request contact on a match, which publishes their trip if needed. The other rider can accept or decline in **My trips**. Both riders can retrieve each other’s number after acceptance, until either trip departs or is cancelled. Phone numbers are never included in search results or the workspace feed.

The Drizzle migrations provision the new schema. Existing Supabase users and posts are not imported.

## Map data

The map renders [OpenFreeMap](https://openfreemap.org/) vector tiles with MapLibre GL and Leaflet. It needs no API key or billing account. The integration follows the approach in the MIT-licensed [shadcn-map](https://github.com/tonghohin/shadcn-map/tree/47c8e9b) component, with the app’s existing shadcn/ui controls.

If tiles or WebGL are unavailable, the picker uses the bundled Hyderabad map. Both maps use [OpenStreetMap data](https://www.openstreetmap.org/copyright) via [OpenMapTiles](https://openmaptiles.org/).

Place autocomplete uses [Photon](https://github.com/komoot/photon) to look up OpenStreetMap names and addresses, with a bias toward Hyderabad. Local development uses Photon’s public demo for occasional searches. For production, set `PHOTON_URL` to a Photon instance you operate or have permission to use. Popular destinations and map pins remain available if search is offline.

## Checks

```sh
npm run lint
npm run typecheck
npm run build
```

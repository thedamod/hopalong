import { z } from "zod";
import { pointSchema } from "@/lib/trip-schemas";
import { CAMPUS, type Point } from "@/lib/trips";

const localDemo = !process.env.PHOTON_URL && process.env.NODE_ENV === "development";
const photonUrl = process.env.PHOTON_URL || (localDemo ? "https://photon.komoot.io/" : undefined);
const querySchema = z.object({
  query: z.string().trim().transform((query) => query.replace(/\s+/g, " ")).pipe(z.string().min(3).max(120)),
});
const featureSchema = z.object({
  geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }),
  properties: z.object({
    name: z.string().optional(),
    street: z.string().optional(),
    housenumber: z.string().optional(),
    district: z.string().optional(),
    city: z.string().optional(),
    county: z.string().optional(),
    state: z.string().optional(),
    country: z.string().optional(),
  }),
});

type Place = Point & { detail: string };
const responseHeaders = { "Cache-Control": "no-store" };
const cache = new Map<string, { expires: number; places: Promise<Place[]> }>();
let nextDemoRequest = 0;

async function searchPlaces(base: string, query: string): Promise<Place[]> {
  const url = new URL("api/", base.endsWith("/") ? base : `${base}/`);
  url.search = new URLSearchParams({
    q: query, lang: "en", lat: String(CAMPUS.lat), lon: String(CAMPUS.lng), limit: "8",
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(6500), cache: "no-store" });
  if (!response.ok) {
    if (localDemo && response.status === 429) nextDemoRequest = Date.now() + 30000;
    throw new Error("Place search is unavailable");
  }

  const { features } = z.object({ features: z.array(z.unknown()) }).parse(await response.json());
  const places = new Map<string, Place>();
  for (const feature of features) {
    const parsed = featureSchema.safeParse(feature);
    if (!parsed.success) continue;
    const { geometry: { coordinates: [lng, lat] }, properties } = parsed.data;
    const address = [properties.housenumber, properties.street].filter(Boolean).join(" ");
    const label = (properties.name?.trim() || address || properties.city?.trim() || "").slice(0, 120);
    const point = pointSchema.safeParse({ label, lat, lng });
    if (!point.success) continue;
    const area = [properties.district, properties.city || properties.county, properties.state, properties.country];
    const detail = [...new Set(area.filter((part) => part && part !== point.data.label))].join(", ");
    places.set(`${lat},${lng},${point.data.label}`, { ...point.data, detail });
  }
  return [...places.values()];
}

export async function POST(request: Request) {
  const parsed = querySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid place query" }, { status: 400, headers: responseHeaders });
  if (!photonUrl) return Response.json({ error: "Place search is unavailable" }, { status: 503, headers: responseHeaders });

  const { query } = parsed.data;
  const key = query.toLowerCase();
  const now = Date.now();
  let cached = cache.get(key);

  if (!cached || cached.expires <= now) {
    if (localDemo && nextDemoRequest > now) {
      return Response.json({ error: "Place search is busy" }, {
        status: 429, headers: { ...responseHeaders, "Retry-After": String(Math.ceil((nextDemoRequest - now) / 1000)) },
      });
    }
    if (localDemo) nextDemoRequest = now + 2000;
    if (cache.size >= 128) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cached = { expires: now + 600000, places: searchPlaces(photonUrl, query) };
    cache.set(key, cached);
  }

  try {
    return Response.json({ places: await cached.places }, { headers: responseHeaders });
  } catch {
    if (cache.get(key) === cached) cache.delete(key);
    return Response.json({ error: "Place search is unavailable" }, { status: 503, headers: responseHeaders });
  }
}

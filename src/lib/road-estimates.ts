import { and, eq, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { decodePolyline6 } from "@/lib/polyline";
import { db } from "@/lib/db";
import { routingRateLimit } from "@/lib/db/schema";
import { CAMPUS, type Direction, type Point } from "@/lib/trips";

export type RoadTimes = {
  between: [number | null, number | null];
  direct: [number | null, number | null];
  shared: [number | null, number | null];
};

const duration = z.number().nonnegative().nullable();
const table = z.object({ code: z.literal("Ok"), durations: z.array(z.array(duration)) });
const line = z.object({
  code: z.literal("Ok"),
  routes: z.array(z.object({
    duration: z.number().nonnegative(),
    distance: z.number().nonnegative(),
    geometry: z.union([z.string().min(4), z.object({
      type: z.literal("LineString"),
      coordinates: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(2),
    })]),
  })).min(1),
});
export type DrivingRoute = z.infer<typeof line>["routes"][number];

const development = process.env.NODE_ENV === "development";
const base = process.env.OSRM_URL || (development ? "https://routing.openstreetmap.de/routed-car/" : undefined);
const publicHosts = new Set(["routing.openstreetmap.de", "router.project-osrm.org"]);
const publicOsrm = Boolean(base && URL.canParse(base) && publicHosts.has(new URL(base).hostname));
const localDemo = development && publicOsrm;
type Cache<T> = Map<string, { until: number; result: Promise<T> }>;
const tables: Cache<z.infer<typeof table>["durations"]> = new Map();
const routes: Cache<DrivingRoute> = new Map();
let nextRequest = 0;

async function fetchRoadData(url: URL) {
  return fetch(url, {
    headers: { "User-Agent": "RYDE/1.0 (+https://ryde-bphc.vercel.app)" },
    signal: AbortSignal.timeout(6500),
    cache: "no-store",
  });
}

async function fetchPublicRoadData(url: URL) {
  return db.transaction(async (tx) => {
    const provider = eq(routingRateLimit.provider, "public-osrm");
    const [slot] = await tx.select({ provider: routingRateLimit.provider }).from(routingRateLimit)
      .where(and(provider, lte(routingRateLimit.nextRequestAt, sql`clock_timestamp()`)))
      .for("update", { skipLocked: true });
    if (!slot) return null;

    // Keep route and table requests serialized across all running instances.
    const response = await fetchRoadData(url).catch(() => null);
    const cooldown = response?.status === 429 ? 30 : 1;
    await tx.update(routingRateLimit).set({
      nextRequestAt: sql`clock_timestamp() + ${cooldown} * interval '1 second'`,
    }).where(provider);
    return response;
  });
}

async function loadRoadData(endpoint: string, path: string) {
  const url = new URL(path, endpoint.endsWith("/") ? endpoint : endpoint + "/");
  const response = publicOsrm && !development ? await fetchPublicRoadData(url) : await fetchRoadData(url);
  if (!response?.ok) {
    if (localDemo && response?.status === 429) nextRequest = Date.now() + 30000;
    throw new Error("Road routing is unavailable");
  }
  return response.json();
}

function add(a: number | null, b: number | null) {
  return a === null || b === null ? null : a + b;
}

async function cachedRoadData<T>(
  cache: Cache<T>,
  points: Point[],
  load: (endpoint: string, coords: string) => Promise<T>,
) {
  if (!base) return null;
  const coords = points.map(({lng, lat}) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(";");
  let item = cache.get(coords);
  const now = Date.now();
  if (!item || item.until <= now) {
    if (localDemo && now < nextRequest) return null;
    if (localDemo) nextRequest = now + 1250;
    if (cache.size >= 128) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    item = { until: now + 600000, result: load(base, coords) };
    cache.set(coords, item);
  }
  try {
    return await item.result;
  } catch {
    if (cache.get(coords) === item) cache.delete(coords);
    return null;
  }
}

function routeTable(points: Point[]) {
  return cachedRoadData(tables, points, async (endpoint, coords) => {
    const data = await loadRoadData(endpoint, `table/v1/driving/${coords}?annotations=duration&generate_hints=false`);
    const { durations } = table.parse(data);
    if (durations.length !== points.length || durations.some((row) => row.length !== points.length)) {
      throw new Error("Incomplete road estimates");
    }
    return durations;
  });
}

export function drivingRoute(points: Point[]) {
  return cachedRoadData(routes, points, async (endpoint, coords) => {
    const data = await loadRoadData(endpoint, `route/v1/driving/${coords}?overview=full&geometries=polyline6&generate_hints=false`);
    const route = line.parse(data).routes[0];
    // Reject invalid geometry before the successful lookup enters the cache.
    if (typeof route.geometry === "string") decodePolyline6(route.geometry);
    return route;
  });
}

export async function itineraryEstimates(points: Point[]) {
  const matrix = await routeTable(points);
  if (!matrix) return null;
  const legs = points.slice(1).map((_, index) => matrix[index][index + 1]);
  return { legs, total: legs.reduce<number | null>((sum, duration) => add(sum, duration), 0) };
}

export async function roadEstimates(direction: Direction, yours: Point, other: Point): Promise<RoadTimes | null> {
  const matrix = await routeTable([CAMPUS, yours, other]);
  if (!matrix) return null;
  const [campus, first, second] = matrix;
  return direction === "to-campus" ? {
      between: [first[2], second[1]],
      direct: [first[0], second[0]],
      shared: [add(first[2], second[0]), add(second[1], first[0])],
    } : {
      between: [first[2], second[1]],
      direct: [campus[1], campus[2]],
      shared: [add(campus[1], first[2]), add(campus[2], second[1])],
  };
}

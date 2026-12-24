import { z } from "zod";
import { CAMPUS, type Direction, type Point } from "@/lib/trips";

export type RoadTimes = {
  between: [number | null, number | null];
  direct: [number | null, number | null];
  shared: [number | null, number | null];
};

const duration = z.number().nonnegative().nullable();
const durationRow = z.tuple([duration, duration, duration]);
const table = z.object({ code: z.literal("Ok"), durations: z.tuple([durationRow, durationRow, durationRow]) });
const demo = !process.env.OSRM_URL && process.env.NODE_ENV === "development";
const base = process.env.OSRM_URL || (demo ? "https://routing.openstreetmap.de/routed-car/" : undefined);
const cache = new Map<string, { until: number; durations: Promise<z.infer<typeof table>["durations"]> }>();
let nextRequest = 0;

async function loadTable(endpoint: string, coords: string) {
  const url = new URL(`table/v1/driving/${coords}?annotations=duration`, endpoint.endsWith("/") ? endpoint : endpoint + "/");
  const response = await fetch(url, {
    headers: { "User-Agent": "HopAlong/0.1 (BITS Hyderabad ride-sharing demo)" },
    signal: AbortSignal.timeout(6500),
    cache: "no-store",
  });
  if (!response.ok) {
    if (demo && response.status === 429) nextRequest = Date.now() + 30000;
    throw new Error("Road routing is unavailable");
  }
  return table.parse(await response.json()).durations;
}

function add(a: number | null, b: number | null) {
  return a === null || b === null ? null : a + b;
}

export async function roadEstimates(direction: Direction, yours: Point, other: Point): Promise<RoadTimes | null> {
  if (!base) return null;
  const coords = [CAMPUS, yours, other].map(({lng, lat}) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(";");
  let item = cache.get(coords);
  const now = Date.now();
  if (!item || item.until <= now) {
    if (demo && now < nextRequest) return null;
    if (demo) nextRequest = now + 1250;
    if (cache.size >= 128) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    item = { until: now + 600000, durations: loadTable(base, coords) };
    cache.set(coords, item);
  }
  try {
    const [campus, first, second] = await item.durations;
    return direction === "to-campus" ? {
      between: [first[2], second[1]],
      direct: [first[0], second[0]],
      shared: [add(first[2], second[0]), add(second[1], first[0])],
    } : {
      between: [first[2], second[1]],
      direct: [campus[1], campus[2]],
      shared: [add(campus[1], first[2]), add(campus[2], second[1])],
    };
  } catch {
    if (cache.get(coords) === item) cache.delete(coords);
    return null;
  }
}

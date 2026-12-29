import { decodePolyline6 } from "@/lib/polyline";
import { drivingRoute } from "@/lib/road-estimates";
import { draftSchema } from "@/lib/trip-schemas";
import { endpoints } from "@/lib/trips";

const routeQuery = draftSchema.pick({ direction: true, point: true, stops: true });

export async function POST(request: Request) {
  const parsed = routeQuery.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid trip" }, { status: 400 });
  const { direction, point, stops = [] } = parsed.data;
  const [from, to] = endpoints(direction, point);
  const route = await drivingRoute([from, ...stops, to]);
  if (!route) return Response.json({ error: "Driving route unavailable" }, { status: 503 });
  if (typeof route.geometry === "string" && new URL(request.url).searchParams.get("geometry") !== "polyline6") {
    return Response.json({ ...route, geometry: { type: "LineString", coordinates: decodePolyline6(route.geometry) } });
  }
  return Response.json(route);
}

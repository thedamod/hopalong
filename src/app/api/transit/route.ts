import { lookupCache } from "@/lib/lookup-cache";
import { scheduledTransit } from "@/lib/transit/schedules";
import { draftSchema } from "@/lib/trip-schemas";
import { endpoints } from "@/lib/trips";

const schedules = lookupCache<ReturnType<typeof scheduledTransit>>(128);
const transitQuery = draftSchema.omit({ id: true });

export async function POST(request: Request) {
  const parsed = transitQuery.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid trip" }, { status: 400 });
  const { point, direction, leavesAt } = parsed.data;
  const [from, to] = endpoints(direction, point);
  try {
    const key = JSON.stringify([direction, point.lat, point.lng, leavesAt]);
    let options = schedules.get(key);
    if (!options) {
      options = scheduledTransit(from, to, leavesAt);
      schedules.set(key, options);
    }
    return Response.json({ options });
  } catch {
    return Response.json({ error: "Transit schedules are unavailable" }, { status: 503 });
  }
}
